"""요청 로그에 endpoint 안에서 정한 사용자·프로젝트가 찍힌다 (BaseHTTPMiddleware 컨텍스트 분리 대응)."""

import json
import logging

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.logging import JsonFormatter, RequestLogMiddleware, set_log_project, set_log_user


class _Capture(logging.Handler):
    """기록 시점에 JSON으로 포맷한다 (실제 stdout 핸들러와 같은 시점)."""

    def __init__(self) -> None:
        super().__init__()
        self.setFormatter(JsonFormatter())
        self.lines: list[dict] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(json.loads(self.format(record)))


def test_request_log_has_user_and_project() -> None:
    app = FastAPI()
    app.add_middleware(RequestLogMiddleware)

    @app.get("/api/projects/{code}/items")
    async def items(code: str) -> dict:
        set_log_user("100001")
        set_log_project(code)
        return {}

    logger = logging.getLogger("app.request")
    cap, old_level = _Capture(), logger.level
    logger.addHandler(cap)
    logger.setLevel(logging.INFO)
    try:
        assert TestClient(app).get("/api/projects/change_point/items").status_code == 200
    finally:
        logger.removeHandler(cap)
        logger.setLevel(old_level)

    line = next(x for x in cap.lines if x["msg"] == "request")
    assert line["user"] == "100001"
    assert line["project"] == "change_point"
    assert line["endpoint"] == "/api/projects/change_point/items"
