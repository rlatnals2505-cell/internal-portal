"""PostgreSQL ORM 모델. 설계 문서 'DB 구축 전략 — 케이스 A'와 같은 구조.

스키마: core(사용자·권한), judge(판정), ops(운영 기록), cache(조회 캐시).
프로젝트 전용 배치 결과 테이블은 prj_<name> 스키마에 각 프로젝트 마이그레이션으로 만든다.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


def _now() -> Any:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


# ---------------------------------------------------------------- core
class User(Base):
    __tablename__ = "users"
    __table_args__ = {"schema": "core"}

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    emp_no: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    dept: Mapped[str | None] = mapped_column(String)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("refresh_mode IN ('realtime','daily')", name="ck_projects_refresh_mode"),
        {"schema": "core"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    category: Mapped[str | None] = mapped_column(String)
    refresh_mode: Mapped[str] = mapped_column(String, nullable=False)
    cache_ttl_sec: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ProjectMember(Base):
    __tablename__ = "project_members"
    __table_args__ = (
        CheckConstraint("role IN ('viewer','judge','manager')", name="ck_members_role"),
        {"schema": "core"},
    )

    project_id: Mapped[int] = mapped_column(ForeignKey("core.projects.id"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("core.users.id"), primary_key=True)
    role: Mapped[str] = mapped_column(String, nullable=False)


class UserPreference(Base):
    __tablename__ = "user_preferences"
    __table_args__ = {"schema": "core"}

    user_id: Mapped[int] = mapped_column(ForeignKey("core.users.id"), primary_key=True)
    scope: Mapped[str] = mapped_column(String, primary_key=True)  # 'global' 또는 프로젝트 코드
    key: Mapped[str] = mapped_column(String, primary_key=True)  # favorites, table_columns, saved_filters, theme
    value: Mapped[Any] = mapped_column(JSONB, nullable=False)
    updated_at: Mapped[datetime] = _now()


class AccessRequest(Base):
    __tablename__ = "access_requests"
    __table_args__ = (
        CheckConstraint("requested_role IN ('viewer','judge')", name="ck_access_role"),
        CheckConstraint("status IN ('pending','approved','rejected')", name="ck_access_status"),
        Index("ix_access_requests_project_status", "project_id", "status"),
        {"schema": "core"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("core.projects.id"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("core.users.id"), nullable=False)
    requested_role: Mapped[str] = mapped_column(String, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String, default="pending", nullable=False)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("core.users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class Session(Base):
    """서버 측 세션. 강제 로그아웃이 가능하도록 DB에 둔다."""

    __tablename__ = "sessions"
    __table_args__ = {"schema": "core"}

    id: Mapped[str] = mapped_column(String, primary_key=True)  # 난수 토큰의 해시
    user_id: Mapped[int] = mapped_column(ForeignKey("core.users.id"), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = _now()


# ---------------------------------------------------------------- judge
class ResultCode(Base):
    __tablename__ = "result_codes"
    __table_args__ = {"schema": "judge"}

    project_id: Mapped[int] = mapped_column(ForeignKey("core.projects.id"), primary_key=True)
    code: Mapped[str] = mapped_column(String, primary_key=True)
    label: Mapped[str] = mapped_column(String, nullable=False)
    color: Mapped[str | None] = mapped_column(String)
    color_dark: Mapped[str | None] = mapped_column(String)
    sort_order: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Judgment(Base):
    """현재 판정 상태. 대상당 1행."""

    __tablename__ = "judgments"
    __table_args__ = (
        UniqueConstraint("project_id", "target_key", name="uq_judgments_target"),
        ForeignKeyConstraint(
            ["project_id", "result_code"], ["judge.result_codes.project_id", "judge.result_codes.code"],
            name="fk_judgments_result_code",
        ),
        {"schema": "judge"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("core.projects.id"), nullable=False)
    target_key: Mapped[str] = mapped_column(String, nullable=False)
    target_attrs: Mapped[dict] = mapped_column(JSONB, nullable=False)
    result_code: Mapped[str] = mapped_column(String, nullable=False)
    result_detail: Mapped[dict | None] = mapped_column(JSONB)
    comment: Mapped[str | None] = mapped_column(Text)
    judged_by: Mapped[int] = mapped_column(ForeignKey("core.users.id"), nullable=False)
    judged_at: Mapped[datetime] = _now()
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class JudgmentHistory(Base):
    """판정 이력. INSERT만 허용 (앱 계정은 UPDATE/DELETE 권한 없음)."""

    __tablename__ = "judgment_history"
    __table_args__ = (
        CheckConstraint("action IN ('create','update','revoke')", name="ck_history_action"),
        Index("ix_history_target", "project_id", "target_key", "judged_at"),
        Index("ix_history_user", "judged_by", "judged_at"),
        {"schema": "judge"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    judgment_id: Mapped[int] = mapped_column(ForeignKey("judge.judgments.id"), nullable=False)
    project_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    target_key: Mapped[str] = mapped_column(String, nullable=False)
    action: Mapped[str] = mapped_column(String, nullable=False)
    result_code: Mapped[str | None] = mapped_column(String)
    result_detail: Mapped[dict | None] = mapped_column(JSONB)
    comment: Mapped[str | None] = mapped_column(Text)
    evidence: Mapped[dict | None] = mapped_column(JSONB)  # 판정 당시 조회조건, 핵심 수치, 데이터 기준시각
    judged_by: Mapped[int] = mapped_column(BigInteger, nullable=False)
    judged_at: Mapped[datetime] = _now()
    version: Mapped[int] = mapped_column(Integer, nullable=False)


# ---------------------------------------------------------------- ops
class BatchRun(Base):
    __tablename__ = "batch_runs"
    __table_args__ = (
        CheckConstraint("status IN ('waiting','running','success','failed')", name="ck_batch_status"),
        Index("ix_batch_runs_job", "project_id", "job_name", "started_at"),
        {"schema": "ops"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("core.projects.id"))
    job_name: Mapped[str] = mapped_column(String, nullable=False)
    data_as_of: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime] = _now()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String, nullable=False)
    row_count: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    triggered_by: Mapped[int | None] = mapped_column(ForeignKey("core.users.id"))  # 수동 재실행자


class BatchRequest(Base):
    """웹에서 요청한 수동 재실행. worker가 주기적으로 가져가 실행한다."""

    __tablename__ = "batch_requests"
    __table_args__ = {"schema": "ops"}

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_code: Mapped[str] = mapped_column(String, nullable=False)
    job_name: Mapped[str] = mapped_column(String, nullable=False)
    params: Mapped[dict | None] = mapped_column(JSONB)  # 예: {"from": "2026-12-01", "to": "2026-12-03"}
    requested_by: Mapped[int] = mapped_column(ForeignKey("core.users.id"), nullable=False)
    requested_at: Mapped[datetime] = _now()
    picked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RequestLog(Base):
    __tablename__ = "request_log"
    __table_args__ = (Index("ix_request_log_ts", "ts"), {"schema": "ops"})

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    ts: Mapped[datetime] = _now()
    request_id: Mapped[str] = mapped_column(String, nullable=False)
    user_id: Mapped[int | None] = mapped_column(BigInteger)
    project_id: Mapped[int | None] = mapped_column(BigInteger)
    method: Mapped[str] = mapped_column(String, nullable=False)
    endpoint: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)


class UsageDaily(Base):
    __tablename__ = "usage_daily"
    __table_args__ = {"schema": "ops"}

    day: Mapped[datetime] = mapped_column(Date, primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    active_users: Mapped[int] = mapped_column(Integer, nullable=False)
    requests: Mapped[int] = mapped_column(Integer, nullable=False)
    judgments: Mapped[int] = mapped_column(Integer, nullable=False)
    avg_ms: Mapped[int | None] = mapped_column(Integer)
    p95_ms: Mapped[int | None] = mapped_column(Integer)
    errors: Mapped[int] = mapped_column(Integer, nullable=False)


class Notice(Base):
    """공지사항. 관리자가 쓰고 모든 사용자가 홈에서 본다. 삭제는 is_active=False."""

    __tablename__ = "notices"
    __table_args__ = (Index("ix_notices_active_created", "is_active", "created_at"), {"schema": "core"})

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    title: Mapped[str] = mapped_column(String, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[int] = mapped_column(ForeignKey("core.users.id"), nullable=False)
    created_at: Mapped[datetime] = _now()
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("core.users.id"))
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Voc(Base):
    """프로젝트별 VOC(사용자 의견·오류 신고). 멤버가 올리고 담당자·관리자가 답변한다."""

    __tablename__ = "vocs"
    __table_args__ = (
        CheckConstraint("category IN ('bug','improve','question','etc')", name="ck_vocs_category"),
        CheckConstraint("status IN ('open','in_progress','done','rejected')", name="ck_vocs_status"),
        Index("ix_vocs_project_status", "project_id", "status"),
        {"schema": "core"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("core.projects.id"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("core.users.id"), nullable=False)
    category: Mapped[str] = mapped_column(String, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, default="open", nullable=False)
    reply: Mapped[str | None] = mapped_column(Text)
    replied_by: Mapped[int | None] = mapped_column(ForeignKey("core.users.id"))
    replied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class AuditLog(Base):
    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_ts", "ts"), {"schema": "ops"})

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    ts: Mapped[datetime] = _now()
    actor_id: Mapped[int | None] = mapped_column(BigInteger)
    action: Mapped[str] = mapped_column(String, nullable=False)  # login, role_grant, access_approve ...
    target: Mapped[dict | None] = mapped_column(JSONB)
    detail: Mapped[dict | None] = mapped_column(JSONB)


# ---------------------------------------------------------------- cache
class QueryCache(Base):
    __tablename__ = "query_cache"
    __table_args__ = (
        Index("ix_query_cache_expires", "expires_at"),
        {"schema": "cache", "prefixes": ["UNLOGGED"]},
    )

    cache_key: Mapped[str] = mapped_column(String, primary_key=True)
    project_code: Mapped[str | None] = mapped_column(String)
    payload: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)  # Parquet 바이너리
    row_count: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = _now()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
