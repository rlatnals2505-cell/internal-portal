"""2단 캐시: 1단계 프로세스 메모리(최대 memory_cache_sec) → 2단계 DB(cache.query_cache, Parquet).

같은 키의 동시 요청은 한 번만 계산한다. [새로고침]은 force=True로 캐시를 건너뛰되,
같은 키는 refresh_min_interval_sec에 한 번만 실제로 다시 조회한다.
"""

import asyncio
import io
import time
from collections.abc import Awaitable, Callable

import pandas as pd

from app.connectors.base import stable_hash
from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.repositories.postgres import PgCacheRepo

_mem: dict[str, tuple[float, pd.DataFrame]] = {}
_last_forced: dict[str, float] = {}
_locks: dict[str, asyncio.Lock] = {}


def make_key(*parts: object) -> str:
    return stable_hash(*parts)


def _remember(key: str, expires_at: float, df: pd.DataFrame, max_entries: int) -> None:
    """메모리 캐시에 넣는다. 개수가 넘으면 만료된 것, 그다음 만료가 가장 이른 것부터 버린다."""
    _mem[key] = (expires_at, df)
    if len(_mem) <= max_entries:
        return
    now = time.time()
    for k in [k for k, (exp, _) in _mem.items() if exp <= now]:
        del _mem[k]
    while len(_mem) > max_entries:
        del _mem[min(_mem, key=lambda k: _mem[k][0])]
    # 잠금 객체도 쓰지 않는 키는 정리 (사용 중인 잠금은 남긴다)
    for k in [k for k, lock in _locks.items() if k not in _mem and not lock.locked()]:
        del _locks[k]


def _to_parquet(df: pd.DataFrame) -> bytes:
    buf = io.BytesIO()
    df.to_parquet(buf, index=False, compression="zstd")
    return buf.getvalue()


def _from_parquet(raw: bytes) -> pd.DataFrame:
    return pd.read_parquet(io.BytesIO(raw))


async def cached_frame(
    key: str,
    ttl_sec: int,
    fetch: Callable[[], Awaitable[pd.DataFrame]],
    project_code: str | None = None,
    force: bool = False,
    use_db: bool = True,
) -> pd.DataFrame:
    s = get_settings()
    now = time.time()
    if force and now - _last_forced.get(key, 0) < s.refresh_min_interval_sec:
        force = False  # 너무 잦은 새로고침은 캐시로 응답
    lock = _locks.setdefault(key, asyncio.Lock())
    async with lock:
        if not force:
            hit = _mem.get(key)
            if hit and hit[0] > now:
                return hit[1]
            if use_db:
                async with get_sessionmaker()() as session:
                    raw = await PgCacheRepo(session).get(key)
                if raw is not None:
                    df = _from_parquet(raw)
                    _remember(key, now + min(ttl_sec, s.memory_cache_sec), df, s.memory_cache_max_entries)
                    return df
        df = await fetch()
        if force:
            _last_forced[key] = now
        _remember(key, now + min(ttl_sec, s.memory_cache_sec), df, s.memory_cache_max_entries)
        if use_db:
            async with get_sessionmaker()() as session:
                await PgCacheRepo(session).put(key, _to_parquet(df), ttl_sec, project_code, len(df))
        return df


def clear_memory_cache() -> None:
    _mem.clear()
