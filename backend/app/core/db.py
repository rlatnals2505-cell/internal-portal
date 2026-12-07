"""SQLAlchemy 비동기 엔진과 세션. 엔진은 첫 사용 시점에 연결한다."""

from collections.abc import AsyncIterator
from functools import lru_cache

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings


@lru_cache
def get_engine() -> AsyncEngine:
    s = get_settings()
    # 커넥션 수 = 웹 워커 수 × pool_size + worker. DB 최대 연결 수를 넘지 않게 조정한다.
    return create_async_engine(s.database_url, pool_size=s.db_pool_size, max_overflow=2, pool_pre_ping=True)


@lru_cache
def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(get_engine(), expire_on_commit=False)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with get_sessionmaker()() as session:
        yield session
