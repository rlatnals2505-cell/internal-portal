"""JSON 한 줄 로그 + request_id.

모든 로그에 request_id, user, project를 붙인다. 사내 로그 수집 도구가 있으면 표준 출력을 그대로 수집하고,
없으면 RequestLogMiddleware가 ops.request_log에 저장하도록 확장한다 (TODO: 수집 도구 확인 후 결정).
"""

import json
import logging
import sys
import time
import uuid
from contextvars import ContextVar
from datetime import UTC, datetime

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

_request_id: ContextVar[str] = ContextVar("request_id", default="-")
_user: ContextVar[str] = ContextVar("user", default="-")
_project: ContextVar[str] = ContextVar("project", default="-")
# 요청 단위 공유 상자. BaseHTTPMiddleware는 endpoint 안에서 set한 ContextVar 값을 볼 수 없으므로
# (endpoint는 복사된 컨텍스트에서 실행된다) 미들웨어가 만든 dict를 endpoint가 직접 고쳐서 넘긴다.
_req_ctx: ContextVar[dict[str, str] | None] = ContextVar("req_ctx", default=None)


def get_request_id() -> str:
    return _request_id.get()


def set_log_user(emp_no: str) -> None:
    _user.set(emp_no)
    ctx = _req_ctx.get()
    if ctx is not None:
        ctx["user"] = emp_no


def set_log_project(code: str) -> None:
    _project.set(code)
    ctx = _req_ctx.get()
    if ctx is not None:
        ctx["project"] = code


def _current(name: str, var: ContextVar[str]) -> str:
    ctx = _req_ctx.get()
    return ctx[name] if ctx is not None else var.get()


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
            "request_id": _request_id.get(),
            "user": _current("user", _user),
            "project": _current("project", _project),
        }
        extra = getattr(record, "fields", None)
        if isinstance(extra, dict):
            payload.update(extra)
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def setup_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    logging.getLogger("uvicorn.access").disabled = True  # RequestLogMiddleware가 대신 기록


class RequestLogMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        _request_id.set(rid)
        _user.set("-")
        _project.set("-")
        _req_ctx.set({"user": "-", "project": "-"})
        start = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers["x-request-id"] = rid
            return response
        finally:
            duration_ms = int((time.perf_counter() - start) * 1000)
            if request.url.path.startswith(("/api", "/auth")):
                logging.getLogger("app.request").info(
                    "request",
                    extra={"fields": {
                        "method": request.method,
                        "endpoint": request.url.path,
                        "status": status,
                        "duration_ms": duration_ms,
                    }},
                )
                # TODO: 로그 수집 도구가 없으면 여기서 ops.request_log에 비동기 저장
