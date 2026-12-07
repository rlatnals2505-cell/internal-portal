"""FastAPI 앱. /api, /auth는 API, 나머지 경로는 빌드된 React(index.html)로 응답한다."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core import admin, api, auth, board
from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.core.errors import AppError, ErrorCode, install_error_handlers
from app.core.logging import RequestLogMiddleware, setup_logging
from app.core.project import discover_projects


@asynccontextmanager
async def lifespan(_: FastAPI):
    discover_projects()
    if get_settings().env != "test":
        try:
            async with get_sessionmaker()() as s:
                await api.sync_projects_to_db(s)
        except Exception:  # noqa: BLE001 - DB가 아직 없어도 앱은 뜨게 한다 (migrate 전 local)
            import logging

            logging.getLogger("app").exception("프로젝트 DB 동기화 실패 (make migrate 했는지 확인)")
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    setup_logging()
    app = FastAPI(title=settings.app_name, lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.add_middleware(GZipMiddleware, minimum_size=1024)  # 그래프 JSON 압축
    app.add_middleware(RequestLogMiddleware)
    install_error_handlers(app)
    app.include_router(auth.router)
    app.include_router(api.router)
    app.include_router(admin.router)
    app.include_router(board.router)
    app.include_router(board.admin_router)
    _mount_frontend(app, Path(settings.static_dir))
    return app


_API_PREFIXES = ("api", "auth")


def _mount_frontend(app: FastAPI, static_dir: Path) -> None:
    if not static_dir.exists():
        return  # local 개발 시에는 Vite 개발 서버(:5173)가 프론트를 담당
    static_dir = static_dir.resolve()  # 상대 경로면 아래 parents 비교가 항상 실패한다
    assets = static_dir / "assets"
    if assets.exists():
        # 파일명에 해시가 붙으므로 긴 캐시. index.html은 캐시하지 않는다.
        app.mount("/assets", StaticFiles(directory=assets), name="assets")
    index = static_dir / "index.html"

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str) -> FileResponse:
        # 없는 API 경로가 index.html(200)로 응답하면 프론트에서 JSON 파싱 오류로만 보인다
        if path.split("/", 1)[0] in _API_PREFIXES:
            raise AppError(ErrorCode.NOT_FOUND)
        candidate = (static_dir / path).resolve()
        if path and candidate.is_file() and static_dir in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


app = create_app()
