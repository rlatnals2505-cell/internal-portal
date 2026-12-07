"""공통 에러 형식. 모든 에러 응답은 {status, code, message, request_id, detail} 형태다.

외부 시스템 에러 원문, SQL, 스택 트레이스는 응답에 넣지 않고 로그에만 남긴다.
"""

import logging
from enum import StrEnum
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.logging import get_request_id

log = logging.getLogger("app.errors")


class ErrorCode(StrEnum):
    UNAUTHENTICATED = "UNAUTHENTICATED"
    FORBIDDEN = "FORBIDDEN"
    NOT_FOUND = "NOT_FOUND"
    JUDGMENT_CONFLICT = "JUDGMENT_CONFLICT"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    TOO_MANY_REQUESTS = "TOO_MANY_REQUESTS"
    UPSTREAM_ERROR = "UPSTREAM_ERROR"
    UPSTREAM_AUTH_FAILED = "UPSTREAM_AUTH_FAILED"
    UPSTREAM_TIMEOUT = "UPSTREAM_TIMEOUT"
    INTERNAL_ERROR = "INTERNAL_ERROR"


_STATUS = {
    ErrorCode.UNAUTHENTICATED: 401,
    ErrorCode.FORBIDDEN: 403,
    ErrorCode.NOT_FOUND: 404,
    ErrorCode.JUDGMENT_CONFLICT: 409,
    ErrorCode.VALIDATION_ERROR: 422,
    ErrorCode.TOO_MANY_REQUESTS: 429,
    ErrorCode.UPSTREAM_ERROR: 502,
    ErrorCode.UPSTREAM_AUTH_FAILED: 503,
    ErrorCode.UPSTREAM_TIMEOUT: 504,
    ErrorCode.INTERNAL_ERROR: 500,
}

_DEFAULT_MESSAGE = {
    ErrorCode.UNAUTHENTICATED: "로그인이 필요합니다.",
    ErrorCode.FORBIDDEN: "권한이 없습니다.",
    ErrorCode.NOT_FOUND: "대상을 찾을 수 없습니다.",
    ErrorCode.JUDGMENT_CONFLICT: "다른 사용자가 먼저 판정했습니다.",
    ErrorCode.VALIDATION_ERROR: "입력값을 확인해 주세요.",
    ErrorCode.TOO_MANY_REQUESTS: "잠시 후 다시 시도해 주세요.",
    ErrorCode.UPSTREAM_ERROR: "데이터 조회에 실패했습니다.",
    ErrorCode.UPSTREAM_AUTH_FAILED: "데이터 시스템 인증에 실패했습니다. 관리자에게 알렸습니다.",
    ErrorCode.UPSTREAM_TIMEOUT: "데이터 조회가 지연되고 있습니다. 조건을 줄여 다시 시도해 주세요.",
    ErrorCode.INTERNAL_ERROR: "처리 중 오류가 발생했습니다.",
}


class AppError(Exception):
    def __init__(self, code: ErrorCode, message: str | None = None, detail: dict[str, Any] | None = None):
        self.code = code
        self.status = _STATUS[code]
        self.message = message or _DEFAULT_MESSAGE[code]
        self.detail = detail or {}
        super().__init__(self.message)


def _body(status: int, code: str, message: str, detail: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"status": status, "code": code, "message": message, "request_id": get_request_id(), "detail": detail or {}}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(_body(exc.status, exc.code, exc.message, exc.detail), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [{"loc": list(e.get("loc", [])), "msg": e.get("msg")} for e in exc.errors()]
        body = _body(422, ErrorCode.VALIDATION_ERROR, _DEFAULT_MESSAGE[ErrorCode.VALIDATION_ERROR], {"fields": fields})
        return JSONResponse(body, status_code=422)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error", exc_info=exc)
        body = _body(500, ErrorCode.INTERNAL_ERROR, _DEFAULT_MESSAGE[ErrorCode.INTERNAL_ERROR])
        return JSONResponse(body, status_code=500)
