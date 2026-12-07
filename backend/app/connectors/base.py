"""모든 커넥터의 공통 동작: 타임아웃, 재시도, 동시 실행 제한, 중복 요청 합치기, 로깅, 에러 변환."""

import asyncio
import hashlib
import json
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, TypeVar

import httpx

from app.core.errors import AppError, ErrorCode

T = TypeVar("T")
log = logging.getLogger("app.connector")


class UpstreamAuthError(Exception):
    pass


def stable_hash(*parts: Any) -> str:
    raw = json.dumps(parts, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


class BaseConnector:
    """하위 커넥터는 name, timeout, max_concurrency를 정하고 _call()로 외부 호출을 감싼다."""

    name: str = "base"
    timeout_sec: float = 30.0
    max_concurrency: int = 5
    retries: int = 2

    def __init__(self) -> None:
        self._sem = asyncio.Semaphore(self.max_concurrency)
        self._inflight: dict[str, asyncio.Future[Any]] = {}

    async def _call(self, op: str, key_parts: tuple[Any, ...], fn: Callable[[], Awaitable[T]]) -> T:
        """같은 key의 요청이 동시에 오면 한 번만 실행하고 결과를 공유한다."""
        key = stable_hash(self.name, op, *key_parts)
        if key in self._inflight:
            return await asyncio.shield(self._inflight[key])
        fut: asyncio.Future[Any] = asyncio.get_running_loop().create_future()
        self._inflight[key] = fut
        try:
            result = await self._run_with_policy(op, fn)
            fut.set_result(result)
            return result
        except BaseException as exc:
            fut.set_exception(exc)
            fut.exception()  # 공유 대기자가 없을 때 경고 방지
            raise
        finally:
            self._inflight.pop(key, None)

    async def _run_with_policy(self, op: str, fn: Callable[[], Awaitable[T]]) -> T:
        attempt = 0
        while True:
            attempt += 1
            start = time.perf_counter()
            try:
                async with self._sem:
                    result = await asyncio.wait_for(fn(), timeout=self.timeout_sec)
                log.info("connector call", extra={"fields": {
                    "connector": self.name, "op": op, "attempt": attempt,
                    "duration_ms": int((time.perf_counter() - start) * 1000),
                    "rows": getattr(result, "shape", [None])[0] if hasattr(result, "shape") else None,
                }})
                return result
            except UpstreamAuthError as exc:
                log.error("connector auth failed", extra={"fields": {"connector": self.name, "op": op}})
                raise AppError(ErrorCode.UPSTREAM_AUTH_FAILED, detail={"source": self.name}) from exc
            except (TimeoutError, httpx.TimeoutException) as exc:
                if attempt > self.retries:
                    log.warning("connector timeout", extra={"fields": {"connector": self.name, "op": op}})
                    raise AppError(ErrorCode.UPSTREAM_TIMEOUT, detail={"source": self.name}) from exc
            except (httpx.TransportError, httpx.HTTPStatusError) as exc:
                retriable = isinstance(exc, httpx.TransportError) or (
                    isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code >= 500
                )
                if not retriable or attempt > self.retries:
                    log.error("connector error", extra={"fields": {
                        "connector": self.name, "op": op, "error": str(exc)[:500],
                    }})
                    raise AppError(ErrorCode.UPSTREAM_ERROR, detail={"source": self.name}) from exc
            await asyncio.sleep(0.5 * attempt)

    async def health(self) -> dict[str, Any]:
        """연결·토큰 상태. worker가 30분마다 호출한다."""
        return {"source": self.name, "ok": True}
