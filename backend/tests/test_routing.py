"""빌드된 프론트 서빙(SPA) 라우팅: API 404 보존, 정적 파일, 경로 이탈 방지."""

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.errors import install_error_handlers
from app.main import _mount_frontend


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<html>INDEX</html>", encoding="utf-8")
    (static / "robots.txt").write_text("User-agent: *", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("SECRET", encoding="utf-8")
    monkeypatch.chdir(tmp_path)  # Docker(WORKDIR=/app)처럼 상대 경로 "static"으로 마운트
    app = FastAPI()
    install_error_handlers(app)
    _mount_frontend(app, Path("static"))
    return TestClient(app)


@pytest.mark.parametrize("path", ["/api/does-not-exist", "/api", "/auth/unknown"])
def test_unknown_api_path_is_json_404(client: TestClient, path: str) -> None:
    r = client.get(path)
    assert r.status_code == 404
    assert r.json()["code"] == "NOT_FOUND"


def test_static_file_served(client: TestClient) -> None:
    r = client.get("/robots.txt")
    assert r.status_code == 200
    assert r.text == "User-agent: *"


@pytest.mark.parametrize("path", ["/", "/p/change-point/judge", "/apiary"])
def test_spa_routes_return_index(client: TestClient, path: str) -> None:
    r = client.get(path)
    assert r.status_code == 200
    assert "INDEX" in r.text


def test_no_path_escape(client: TestClient) -> None:
    r = client.get("/..%2fsecret.txt")
    assert "SECRET" not in r.text
