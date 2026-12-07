"""PostgreSQL 구현 (설계 문서 케이스 A)."""

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, delete, insert, not_, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.models import Judgment, JudgmentHistory, Project, QueryCache, User, UserPreference
from app.repositories.base import HistoryRecord, JudgmentConflict, JudgmentRecord, LogQuery, LogRecord, SaveCommand


async def _project_id(s: AsyncSession, code: str) -> int:
    pid = await s.scalar(select(Project.id).where(Project.code == code))
    if pid is None:
        raise LookupError(f"프로젝트가 DB에 없습니다: {code}")
    return pid


class PgJudgmentRepo:
    def __init__(self, session: AsyncSession):
        self.s = session

    async def get_current(self, project_code: str, target_keys: list[str] | None = None) -> dict[str, JudgmentRecord]:
        pid = await _project_id(self.s, project_code)
        q = (
            select(Judgment, User.name)
            .join(User, User.id == Judgment.judged_by)
            .where(Judgment.project_id == pid)
        )
        if target_keys is not None:
            q = q.where(Judgment.target_key.in_(target_keys))
        rows = (await self.s.execute(q)).all()
        return {j.target_key: self._rec(project_code, j, name) for j, name in rows}

    async def save(self, cmd: SaveCommand) -> JudgmentRecord:
        pid = await _project_id(self.s, cmd.project_code)
        now = datetime.now(UTC)
        values = dict(
            result_code=cmd.result_code, result_detail=cmd.result_detail, comment=cmd.comment,
            judged_by=cmd.user_id, judged_at=now,
        )
        # 현재 상태 갱신과 이력 추가를 한 트랜잭션으로 처리한다.
        try:
            if cmd.expected_version == 0:
                try:
                    jid = await self.s.scalar(
                        insert(Judgment).values(
                            project_id=pid, target_key=cmd.target_key, target_attrs=cmd.target_attrs, version=1, **values
                        ).returning(Judgment.id)
                    )
                except IntegrityError:
                    await self.s.rollback()
                    raise JudgmentConflict(await self._latest(cmd.project_code, cmd.target_key)) from None
                version, action = 1, "create"
            else:
                row = (await self.s.execute(
                    update(Judgment)
                    .where(Judgment.project_id == pid, Judgment.target_key == cmd.target_key,
                           Judgment.version == cmd.expected_version)
                    .values(version=Judgment.version + 1, **values)
                    .returning(Judgment.id, Judgment.version)
                )).first()
                if row is None:
                    await self.s.rollback()
                    raise JudgmentConflict(await self._latest(cmd.project_code, cmd.target_key))
                jid, version = row
                action = "update"
            await self.s.execute(insert(JudgmentHistory).values(
                judgment_id=jid, project_id=pid, target_key=cmd.target_key, action=action,
                result_code=cmd.result_code, result_detail=cmd.result_detail, comment=cmd.comment,
                evidence=cmd.evidence, judged_by=cmd.user_id, judged_at=now, version=version,
            ))
            await self.s.commit()
        except JudgmentConflict:
            raise
        except Exception:
            await self.s.rollback()
            raise
        latest = await self._latest(cmd.project_code, cmd.target_key)
        assert latest is not None
        return latest

    async def history(self, project_code: str, target_key: str) -> list[HistoryRecord]:
        pid = await _project_id(self.s, project_code)
        rows = (await self.s.execute(
            select(JudgmentHistory, User.name)
            .join(User, User.id == JudgmentHistory.judged_by)
            .where(JudgmentHistory.project_id == pid, JudgmentHistory.target_key == target_key)
            .order_by(JudgmentHistory.judged_at.desc())
        )).all()
        return [HistoryRecord(h.action, h.result_code, h.comment, name, h.judged_at, h.version, h.evidence)
                for h, name in rows]

    async def log(self, project_code: str, query: LogQuery) -> list[LogRecord]:
        """프로젝트 판정 이력 목록 (최신순). 대상 속성은 현재 판정 행에서 가져온다."""
        pid = await _project_id(self.s, project_code)
        h = JudgmentHistory
        stmt = (
            select(h, User.name, Judgment.target_attrs)
            .join(User, User.id == h.judged_by)
            .join(Judgment, Judgment.id == h.judgment_id)
            .where(h.project_id == pid)
        )
        if query.since is not None:
            stmt = stmt.where(h.judged_at >= query.since)
        if query.until is not None:
            stmt = stmt.where(h.judged_at < query.until)
        if query.result_code:
            stmt = stmt.where(h.result_code == query.result_code)
        if query.judged_by:
            stmt = stmt.where(User.name.ilike(f"%{_like(query.judged_by)}%", escape="\\"))
        if query.q:
            stmt = stmt.where(h.target_key.ilike(f"%{_like(query.q)}%", escape="\\"))
        for part in query.key_has:
            stmt = stmt.where(_key_part(h.target_key, part))
        for group in query.key_lacks:
            stmt = stmt.where(not_(and_(*(_key_part(h.target_key, part) for part in group))))
        stmt = stmt.order_by(h.judged_at.desc(), h.id.desc()).limit(query.limit)
        rows = (await self.s.execute(stmt)).all()
        return [LogRecord(e.target_key, attrs or {}, e.action, e.result_code, e.comment, name, e.judged_at, e.version)
                for e, name, attrs in rows]

    async def _latest(self, project_code: str, target_key: str) -> JudgmentRecord | None:
        return (await self.get_current(project_code, [target_key])).get(target_key)

    @staticmethod
    def _rec(code: str, j: Judgment, name: str) -> JudgmentRecord:
        return JudgmentRecord(j.id, code, j.target_key, j.target_attrs, j.result_code, j.result_detail, j.comment,
                              j.judged_by, name, j.judged_at, j.version)


def _like(text: str) -> str:
    """LIKE 패턴 글자(%, _)를 글자 그대로 찾게 한다"""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _key_part(col: Any, part: str) -> Any:
    """판정 키(KEY=VALUE|KEY=VALUE)에 조각이 통째로 있나 (repositories.base.key_has_part와 같은 규칙)"""
    p = _like(part)
    return or_(col == part, col.like(f"{p}|%", escape="\\"), col.like(f"%|{p}", escape="\\"),
               col.like(f"%|{p}|%", escape="\\"))


class PgCacheRepo:
    def __init__(self, session: AsyncSession):
        self.s = session

    async def get(self, key: str) -> bytes | None:
        return await self.s.scalar(
            select(QueryCache.payload).where(QueryCache.cache_key == key, QueryCache.expires_at > datetime.now(UTC))
        )

    async def put(self, key: str, payload: bytes, ttl_sec: int, project_code: str | None, row_count: int) -> None:
        expires = datetime.now(UTC) + timedelta(seconds=ttl_sec)
        stmt = pg_insert(QueryCache).values(cache_key=key, payload=payload, project_code=project_code,
                                            row_count=row_count, expires_at=expires)
        stmt = stmt.on_conflict_do_update(index_elements=[QueryCache.cache_key],
                                          set_={"payload": payload, "row_count": row_count, "expires_at": expires})
        await self.s.execute(stmt)
        await self.s.commit()

    async def purge_expired(self) -> int:
        res = await self.s.execute(delete(QueryCache).where(QueryCache.expires_at <= datetime.now(UTC)))
        await self.s.commit()
        return res.rowcount or 0


class PgPreferenceRepo:
    def __init__(self, session: AsyncSession):
        self.s = session

    async def get(self, user_id: int | str, scope: str, key: str) -> Any | None:
        return await self.s.scalar(select(UserPreference.value).where(
            UserPreference.user_id == user_id, UserPreference.scope == scope, UserPreference.key == key))

    async def put(self, user_id: int | str, scope: str, key: str, value: Any) -> None:
        stmt = pg_insert(UserPreference).values(user_id=user_id, scope=scope, key=key, value=value)
        stmt = stmt.on_conflict_do_update(
            index_elements=[UserPreference.user_id, UserPreference.scope, UserPreference.key],
            set_={"value": value, "updated_at": datetime.now(UTC)},
        )
        await self.s.execute(stmt)
        await self.s.commit()
