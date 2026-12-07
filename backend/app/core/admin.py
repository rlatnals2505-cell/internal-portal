"""관리 API (/api/admin). 포털 관리자(core.users.is_admin) 전용.

화면: 프론트 /admin (운영 현황 · 사용자 · 프로젝트 · 감사 로그).
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.connectors import get_connectors
from app.core.auth import AuthUser, require_admin
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.core.models import AccessRequest, AuditLog, BatchRun, Project, ProjectMember, Session, UsageDaily, User

router = APIRouter(prefix="/api/admin", tags=["admin"])


# ---------------------------------------------------------------- 응답 모델
class AdminUser(BaseModel):
    emp_no: str
    name: str
    dept: str | None
    is_admin: bool
    is_active: bool
    last_login_at: datetime | None
    roles: dict[str, str]  # 프로젝트 코드 → 역할


class AdminProject(BaseModel):
    code: str
    name: str
    category: str | None
    refresh_mode: str
    is_active: bool
    members: int
    managers: list[str]  # 담당자 이름
    pending_requests: int
    last_batch_status: str | None
    last_batch_at: datetime | None


class BatchRunOut(BaseModel):
    id: int
    project: str | None
    job: str
    status: str
    started_at: datetime
    finished_at: datetime | None
    rows: int | None
    data_as_of: datetime | None
    error: str | None


class UsageOut(BaseModel):
    day: date
    project: str
    active_users: int
    requests: int
    judgments: int
    avg_ms: int | None
    p95_ms: int | None
    errors: int


class ConnectorHealth(BaseModel):
    source: str
    ok: bool
    reason: str | None = None


class AuditLogOut(BaseModel):
    id: int
    ts: datetime
    actor_emp_no: str | None
    actor_name: str | None
    action: str
    target: dict[str, Any] | None
    detail: dict[str, Any] | None


class Ok(BaseModel):
    ok: bool = True


class AdminFlagIn(BaseModel):
    is_admin: bool


class ActiveFlagIn(BaseModel):
    is_active: bool


# ---------------------------------------------------------------- 사용자
@router.get("/users", response_model=list[AdminUser])
async def users(_: AuthUser = Depends(require_admin), s: AsyncSession = Depends(get_session)) -> list[AdminUser]:
    rows = (await s.scalars(select(User).order_by(User.name))).all()
    roles: dict[int, dict[str, str]] = {}
    for uid, code, role in (await s.execute(
        select(ProjectMember.user_id, Project.code, ProjectMember.role).join(Project, Project.id == ProjectMember.project_id)
    )).all():
        roles.setdefault(uid, {})[code] = role
    return [AdminUser(emp_no=u.emp_no, name=u.name, dept=u.dept, is_admin=u.is_admin, is_active=u.is_active,
                      last_login_at=u.last_login_at, roles=roles.get(u.id, {})) for u in rows]


async def _target_user(s: AsyncSession, emp_no: str, actor: AuthUser) -> User:
    user = await s.scalar(select(User).where(User.emp_no == emp_no))
    if user is None:
        raise AppError(ErrorCode.NOT_FOUND)
    if user.id == actor.id:  # 자기 권한을 스스로 내려 관리자가 아무도 없게 되는 일을 막는다
        raise AppError(ErrorCode.VALIDATION_ERROR, "자기 자신의 관리자 권한·사용 여부는 바꿀 수 없습니다.")
    return user


@router.put("/users/{emp_no}/admin", response_model=Ok)
async def set_admin(emp_no: str, body: AdminFlagIn, actor: AuthUser = Depends(require_admin),
                    s: AsyncSession = Depends(get_session)) -> Ok:
    user = await _target_user(s, emp_no, actor)
    user.is_admin = body.is_admin
    s.add(AuditLog(actor_id=actor.id, action="admin_set", target={"emp_no": emp_no}, detail={"is_admin": body.is_admin}))
    await s.commit()
    return Ok()


@router.put("/users/{emp_no}/active", response_model=Ok)
async def set_active(emp_no: str, body: ActiveFlagIn, actor: AuthUser = Depends(require_admin),
                     s: AsyncSession = Depends(get_session)) -> Ok:
    """사용 중지하면 그 사용자의 세션을 모두 지워 바로 로그아웃시킨다."""
    user = await _target_user(s, emp_no, actor)
    user.is_active = body.is_active
    if not body.is_active:
        await s.execute(delete(Session).where(Session.user_id == user.id))
    s.add(AuditLog(actor_id=actor.id, action="active_set", target={"emp_no": emp_no},
                   detail={"is_active": body.is_active}))
    await s.commit()
    return Ok()


@router.post("/users/{emp_no}/logout", response_model=Ok)
async def force_logout(emp_no: str, actor: AuthUser = Depends(require_admin),
                       s: AsyncSession = Depends(get_session)) -> Ok:
    """강제 로그아웃: 세션만 지운다 (다음 접속 때 다시 로그인)."""
    user = await s.scalar(select(User).where(User.emp_no == emp_no))
    if user is None:
        raise AppError(ErrorCode.NOT_FOUND)
    await s.execute(delete(Session).where(Session.user_id == user.id))
    s.add(AuditLog(actor_id=actor.id, action="force_logout", target={"emp_no": emp_no}))
    await s.commit()
    return Ok()


# ---------------------------------------------------------------- 프로젝트
@router.get("/projects", response_model=list[AdminProject])
async def projects(_: AuthUser = Depends(require_admin), s: AsyncSession = Depends(get_session)) -> list[AdminProject]:
    members = dict((await s.execute(
        select(ProjectMember.project_id, func.count()).group_by(ProjectMember.project_id))).all())
    managers: dict[int, list[str]] = {}
    for pid, name in (await s.execute(
        select(ProjectMember.project_id, User.name).join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.role == "manager").order_by(User.name)
    )).all():
        managers.setdefault(pid, []).append(name)
    pending = dict((await s.execute(
        select(AccessRequest.project_id, func.count()).where(AccessRequest.status == "pending")
        .group_by(AccessRequest.project_id))).all())
    last_id = select(func.max(BatchRun.id)).group_by(BatchRun.project_id).scalar_subquery()
    last = {r.project_id: r for r in (await s.scalars(select(BatchRun).where(BatchRun.id.in_(last_id)))).all()}
    out = []
    for p in (await s.scalars(select(Project).order_by(Project.name))).all():
        b = last.get(p.id)
        out.append(AdminProject(
            code=p.code, name=p.name, category=p.category, refresh_mode=p.refresh_mode, is_active=p.is_active,
            members=members.get(p.id, 0), managers=managers.get(p.id, []), pending_requests=pending.get(p.id, 0),
            last_batch_status=b.status if b else None, last_batch_at=b.started_at if b else None,
        ))
    return out


# ---------------------------------------------------------------- 운영
@router.get("/batch-runs", response_model=list[BatchRunOut])
async def batch_runs(_: AuthUser = Depends(require_admin), s: AsyncSession = Depends(get_session),
                     limit: int = Query(100, ge=1, le=500), status: str | None = None) -> list[BatchRunOut]:
    q = (select(BatchRun, Project.code).join(Project, Project.id == BatchRun.project_id, isouter=True)
         .order_by(BatchRun.started_at.desc()).limit(limit))
    if status:
        q = q.where(BatchRun.status == status)
    rows = (await s.execute(q)).all()
    return [BatchRunOut(id=r.id, project=code, job=r.job_name, status=r.status, started_at=r.started_at,
                        finished_at=r.finished_at, rows=r.row_count, data_as_of=r.data_as_of, error=r.error)
            for r, code in rows]


@router.get("/usage", response_model=list[UsageOut])
async def usage(_: AuthUser = Depends(require_admin), s: AsyncSession = Depends(get_session),
                days: int = Query(30, ge=1, le=366)) -> list[UsageOut]:
    since = datetime.now(UTC).date() - timedelta(days=days)
    rows = (await s.execute(
        select(UsageDaily, Project.code).join(Project, Project.id == UsageDaily.project_id)
        .where(UsageDaily.day >= since).order_by(UsageDaily.day.desc())
    )).all()
    return [UsageOut(day=u.day, project=code, active_users=u.active_users, requests=u.requests, judgments=u.judgments,
                     avg_ms=u.avg_ms, p95_ms=u.p95_ms, errors=u.errors) for u, code in rows]


@router.get("/connectors", response_model=list[ConnectorHealth])
async def connectors_health(_: AuthUser = Depends(require_admin)) -> list[ConnectorHealth]:
    return [ConnectorHealth(**await c.health()) for c in get_connectors().all()]


@router.get("/audit-logs", response_model=list[AuditLogOut])
async def audit_logs(_: AuthUser = Depends(require_admin), s: AsyncSession = Depends(get_session),
                     action: str | None = None, emp_no: str | None = None,
                     limit: int = Query(200, ge=1, le=1000)) -> list[AuditLogOut]:
    """감사 로그 (최근 순). action: login, admin_set, active_set, force_logout, access_approved ..."""
    q = (select(AuditLog, User.emp_no, User.name).join(User, User.id == AuditLog.actor_id, isouter=True)
         .order_by(AuditLog.ts.desc()).limit(limit))
    if action:
        q = q.where(AuditLog.action == action)
    if emp_no:
        q = q.where(User.emp_no == emp_no)
    return [AuditLogOut(id=a.id, ts=a.ts, actor_emp_no=e, actor_name=n, action=a.action, target=a.target, detail=a.detail)
            for a, e, n in (await s.execute(q)).all()]
