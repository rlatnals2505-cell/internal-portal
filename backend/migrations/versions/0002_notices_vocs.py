"""공지사항(core.notices)과 프로젝트별 VOC(core.vocs).

- 공지사항: 포털 관리자가 쓰고, 로그인한 모든 사용자가 홈에서 본다. 삭제는 is_active=false (기록 보존).
- VOC: 프로젝트 멤버가 그 프로젝트에 올리고, 담당자·관리자가 상태를 바꾸고 답변한다.

Revision ID: 0002_notices_vocs
"""

import sqlalchemy as sa
from alembic import op

revision = "0002_notices_vocs"
down_revision = "0001_init"
branch_labels = None
depends_on = None


def _now(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    op.create_table(
        "notices",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("title", sa.String, nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("pinned", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("created_by", sa.BigInteger, sa.ForeignKey("core.users.id"), nullable=False),
        _now("created_at"),
        sa.Column("updated_by", sa.BigInteger, sa.ForeignKey("core.users.id")),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
        schema="core",
    )
    op.create_index("ix_notices_active_created", "notices", ["is_active", "created_at"], schema="core")

    op.create_table(
        "vocs",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("project_id", sa.BigInteger, sa.ForeignKey("core.projects.id"), nullable=False),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("core.users.id"), nullable=False),
        sa.Column("category", sa.String, nullable=False),
        sa.Column("title", sa.String, nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("status", sa.String, nullable=False, server_default="open"),
        sa.Column("reply", sa.Text),
        sa.Column("replied_by", sa.BigInteger, sa.ForeignKey("core.users.id")),
        sa.Column("replied_at", sa.DateTime(timezone=True)),
        _now("created_at"),
        sa.CheckConstraint("category IN ('bug','improve','question','etc')", name="ck_vocs_category"),
        sa.CheckConstraint("status IN ('open','in_progress','done','rejected')", name="ck_vocs_status"),
        schema="core",
    )
    op.create_index("ix_vocs_project_status", "vocs", ["project_id", "status"], schema="core")

    # 0001의 GRANT ... ON ALL TABLES는 그때 있던 테이블에만 적용되므로 새 테이블에 다시 준다
    op.execute("""
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
        GRANT SELECT, INSERT, UPDATE ON core.notices, core.vocs TO app_rw;
        GRANT USAGE ON ALL SEQUENCES IN SCHEMA core TO app_rw;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_ro') THEN
        GRANT SELECT ON core.notices, core.vocs TO app_ro;
      END IF;
    END $$;
    """)


def downgrade() -> None:
    op.drop_table("vocs", schema="core")
    op.drop_table("notices", schema="core")
