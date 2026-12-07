"""초기 스키마: core, judge, ops, cache.

이 파일은 앱 모델(app.core.models)을 import 하지 않고 테이블을 직접 정의한다.
모델을 바꾸면 새 마이그레이션을 추가할 뿐 이 파일은 고치지 않는다.
(create_all을 쓰면 모델이 바뀐 뒤 새 DB에서 0001이 최신 테이블을 만들어 다음 마이그레이션이 중복 오류로 실패한다.)

이후 변경은 `alembic revision --autogenerate -m "..."`로 만들고 관리자 승인 경로로만 병합한다.
컬럼 삭제처럼 되돌릴 수 없는 변경은 '추가 → 코드 전환 → 다음 배포에서 삭제' 두 단계로 나눈다.

Revision ID: 0001_init
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001_init"
down_revision = None
branch_labels = None
depends_on = None

SCHEMAS = ("core", "judge", "ops", "cache")


def _tz(name: str, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _now(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    for schema in SCHEMAS:
        op.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")

    # ------------------------------------------------------------ core
    op.create_table(
        "users",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("emp_no", sa.String, nullable=False, unique=True),
        sa.Column("name", sa.String, nullable=False),
        sa.Column("dept", sa.String),
        sa.Column("is_admin", sa.Boolean, nullable=False),
        sa.Column("is_active", sa.Boolean, nullable=False),
        _tz("last_login_at"),
        _now("created_at"),
        schema="core",
    )
    op.create_table(
        "projects",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("code", sa.String, nullable=False, unique=True),
        sa.Column("name", sa.String, nullable=False),
        sa.Column("category", sa.String),
        sa.Column("refresh_mode", sa.String, nullable=False),
        sa.Column("cache_ttl_sec", sa.Integer),
        sa.Column("is_active", sa.Boolean, nullable=False),
        sa.CheckConstraint("refresh_mode IN ('realtime','daily')", name="ck_projects_refresh_mode"),
        schema="core",
    )
    op.create_table(
        "project_members",
        sa.Column("project_id", sa.BigInteger, sa.ForeignKey("core.projects.id"), primary_key=True),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("core.users.id"), primary_key=True),
        sa.Column("role", sa.String, nullable=False),
        sa.CheckConstraint("role IN ('viewer','judge','manager')", name="ck_members_role"),
        schema="core",
    )
    op.create_table(
        "user_preferences",
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("core.users.id"), primary_key=True),
        sa.Column("scope", sa.String, primary_key=True),
        sa.Column("key", sa.String, primary_key=True),
        sa.Column("value", JSONB, nullable=False),
        _now("updated_at"),
        schema="core",
    )
    op.create_table(
        "access_requests",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("project_id", sa.BigInteger, sa.ForeignKey("core.projects.id"), nullable=False),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("core.users.id"), nullable=False),
        sa.Column("requested_role", sa.String, nullable=False),
        sa.Column("reason", sa.Text),
        sa.Column("status", sa.String, nullable=False),
        sa.Column("decided_by", sa.BigInteger, sa.ForeignKey("core.users.id")),
        _tz("decided_at"),
        _now("created_at"),
        sa.CheckConstraint("requested_role IN ('viewer','judge')", name="ck_access_role"),
        sa.CheckConstraint("status IN ('pending','approved','rejected')", name="ck_access_status"),
        schema="core",
    )
    op.create_index("ix_access_requests_project_status", "access_requests", ["project_id", "status"], schema="core")
    op.create_table(
        "sessions",
        sa.Column("id", sa.String, primary_key=True),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("core.users.id"), nullable=False),
        _tz("expires_at", nullable=False),
        _now("created_at"),
        schema="core",
    )

    # ------------------------------------------------------------ judge
    op.create_table(
        "result_codes",
        sa.Column("project_id", sa.BigInteger, sa.ForeignKey("core.projects.id"), primary_key=True),
        sa.Column("code", sa.String, primary_key=True),
        sa.Column("label", sa.String, nullable=False),
        sa.Column("color", sa.String),
        sa.Column("color_dark", sa.String),
        sa.Column("sort_order", sa.Integer),
        sa.Column("is_active", sa.Boolean, nullable=False),
        schema="judge",
    )
    op.create_table(
        "judgments",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("project_id", sa.BigInteger, sa.ForeignKey("core.projects.id"), nullable=False),
        sa.Column("target_key", sa.String, nullable=False),
        sa.Column("target_attrs", JSONB, nullable=False),
        sa.Column("result_code", sa.String, nullable=False),
        sa.Column("result_detail", JSONB),
        sa.Column("comment", sa.Text),
        sa.Column("judged_by", sa.BigInteger, sa.ForeignKey("core.users.id"), nullable=False),
        _now("judged_at"),
        sa.Column("version", sa.Integer, nullable=False),
        sa.UniqueConstraint("project_id", "target_key", name="uq_judgments_target"),
        sa.ForeignKeyConstraint(
            ["project_id", "result_code"], ["judge.result_codes.project_id", "judge.result_codes.code"],
            name="fk_judgments_result_code",
        ),
        schema="judge",
    )
    op.create_table(
        "judgment_history",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("judgment_id", sa.BigInteger, sa.ForeignKey("judge.judgments.id"), nullable=False),
        sa.Column("project_id", sa.BigInteger, nullable=False),
        sa.Column("target_key", sa.String, nullable=False),
        sa.Column("action", sa.String, nullable=False),
        sa.Column("result_code", sa.String),
        sa.Column("result_detail", JSONB),
        sa.Column("comment", sa.Text),
        sa.Column("evidence", JSONB),
        sa.Column("judged_by", sa.BigInteger, nullable=False),
        _now("judged_at"),
        sa.Column("version", sa.Integer, nullable=False),
        sa.CheckConstraint("action IN ('create','update','revoke')", name="ck_history_action"),
        schema="judge",
    )
    op.create_index("ix_history_target", "judgment_history", ["project_id", "target_key", "judged_at"], schema="judge")
    op.create_index("ix_history_user", "judgment_history", ["judged_by", "judged_at"], schema="judge")

    # ------------------------------------------------------------ ops
    op.create_table(
        "batch_runs",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("project_id", sa.BigInteger, sa.ForeignKey("core.projects.id")),
        sa.Column("job_name", sa.String, nullable=False),
        _tz("data_as_of"),
        _now("started_at"),
        _tz("finished_at"),
        sa.Column("status", sa.String, nullable=False),
        sa.Column("row_count", sa.Integer),
        sa.Column("error", sa.Text),
        sa.Column("triggered_by", sa.BigInteger, sa.ForeignKey("core.users.id")),
        sa.CheckConstraint("status IN ('waiting','running','success','failed')", name="ck_batch_status"),
        schema="ops",
    )
    op.create_index("ix_batch_runs_job", "batch_runs", ["project_id", "job_name", "started_at"], schema="ops")
    op.create_table(
        "batch_requests",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("project_code", sa.String, nullable=False),
        sa.Column("job_name", sa.String, nullable=False),
        sa.Column("params", JSONB),
        sa.Column("requested_by", sa.BigInteger, sa.ForeignKey("core.users.id"), nullable=False),
        _now("requested_at"),
        _tz("picked_at"),
        schema="ops",
    )
    op.create_table(
        "request_log",
        sa.Column("id", sa.BigInteger, primary_key=True),
        _now("ts"),
        sa.Column("request_id", sa.String, nullable=False),
        sa.Column("user_id", sa.BigInteger),
        sa.Column("project_id", sa.BigInteger),
        sa.Column("method", sa.String, nullable=False),
        sa.Column("endpoint", sa.String, nullable=False),
        sa.Column("status", sa.Integer, nullable=False),
        sa.Column("duration_ms", sa.Integer, nullable=False),
        schema="ops",
    )
    op.create_index("ix_request_log_ts", "request_log", ["ts"], schema="ops")
    op.create_table(
        "usage_daily",
        sa.Column("day", sa.Date, primary_key=True),
        sa.Column("project_id", sa.BigInteger, primary_key=True),
        sa.Column("active_users", sa.Integer, nullable=False),
        sa.Column("requests", sa.Integer, nullable=False),
        sa.Column("judgments", sa.Integer, nullable=False),
        sa.Column("avg_ms", sa.Integer),
        sa.Column("p95_ms", sa.Integer),
        sa.Column("errors", sa.Integer, nullable=False),
        schema="ops",
    )
    op.create_table(
        "audit_log",
        sa.Column("id", sa.BigInteger, primary_key=True),
        _now("ts"),
        sa.Column("actor_id", sa.BigInteger),
        sa.Column("action", sa.String, nullable=False),
        sa.Column("target", JSONB),
        sa.Column("detail", JSONB),
        schema="ops",
    )
    op.create_index("ix_audit_ts", "audit_log", ["ts"], schema="ops")

    # ------------------------------------------------------------ cache
    op.create_table(
        "query_cache",
        sa.Column("cache_key", sa.String, primary_key=True),
        sa.Column("project_code", sa.String),
        sa.Column("payload", sa.LargeBinary, nullable=False),  # Parquet 바이너리
        sa.Column("row_count", sa.Integer),
        _now("created_at"),
        _tz("expires_at", nullable=False),
        schema="cache",
        prefixes=["UNLOGGED"],
    )
    op.create_index("ix_query_cache_expires", "query_cache", ["expires_at"], schema="cache")

    # 앱 실행 계정 권한 (계정이 있을 때만). 판정 이력·감사 로그는 INSERT만 허용해 변조를 막는다.
    op.execute("""
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
        GRANT USAGE ON SCHEMA core, judge, ops, cache TO app_rw;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA core, ops, cache TO app_rw;
        GRANT SELECT, INSERT, UPDATE ON judge.judgments, judge.result_codes TO app_rw;
        GRANT SELECT, INSERT ON judge.judgment_history, ops.audit_log TO app_rw;
        REVOKE UPDATE, DELETE ON judge.judgment_history, ops.audit_log FROM app_rw;
        GRANT USAGE ON ALL SEQUENCES IN SCHEMA core, judge, ops TO app_rw;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_ro') THEN
        GRANT USAGE ON SCHEMA core, judge, ops TO app_ro;
        GRANT SELECT ON ALL TABLES IN SCHEMA core, judge, ops TO app_ro;
      END IF;
    END $$;
    """)


def downgrade() -> None:
    raise RuntimeError("초기 스키마는 되돌리지 않습니다.")
