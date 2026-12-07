"""로그인 리다이렉트는 앱 내부 경로만 허용하고 next를 인코딩해서 넘긴다."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.auth import router
from app.core.errors import install_error_handlers


@pytest.fixture
def client() -> TestClient:
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(router)
    return TestClient(app, follow_redirects=False)


def test_next_is_encoded(client: TestClient) -> None:
    r = client.get("/auth/login", params={"next": "/p/change-point/judge?status=all&q=A1"})
    assert r.headers["location"] == "/login?next=%2Fp%2Fchange-point%2Fjudge%3Fstatus%3Dall%26q%3DA1"


@pytest.mark.parametrize("bad", ["https://evil.example", "//evil.example", r"/\evil.example", "javascript:alert(1)"])
def test_external_next_falls_back_to_root(client: TestClient, bad: str) -> None:
    r = client.get("/auth/login", params={"next": bad})
    assert r.headers["location"] == "/login?next=%2F"
