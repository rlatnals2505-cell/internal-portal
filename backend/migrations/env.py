"""Alembic 환경. DATABASE_URL은 앱 설정에서 읽는다 (마이그레이션은 app_owner 계정으로 CI에서만 실행)."""

import asyncio

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.core.models import Base

target_metadata = Base.metadata
SCHEMAS = ("core", "judge", "ops", "cache")


def include_name(name, type_, parent_names):  # noqa: ANN001
    if type_ == "schema":
        return name in SCHEMAS or (name or "").startswith("prj_")
    return True


def run_offline() -> None:
    context.configure(url=get_settings().database_url, target_metadata=target_metadata, literal_binds=True,
                      include_schemas=True, include_name=include_name)
    with context.begin_transaction():
        context.run_migrations()


def _do_run(connection) -> None:  # noqa: ANN001
    context.configure(connection=connection, target_metadata=target_metadata, include_schemas=True,
                      include_name=include_name, version_table_schema="public")
    with context.begin_transaction():
        context.run_migrations()


async def run_online() -> None:
    engine = create_async_engine(get_settings().database_url)
    async with engine.connect() as conn:
        await conn.run_sync(_do_run)
    await engine.dispose()


if context.is_offline_mode():
    run_offline()
else:
    asyncio.run(run_online())
