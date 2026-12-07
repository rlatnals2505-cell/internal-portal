"""공지사항과 프로젝트별 VOC API.

- 공지사항: GET /api/notices (로그인 사용자), 작성·수정·내림은 /api/admin/notices (관리자)
- VOC: 메뉴(프로젝트)마다 올리고, 화면에서는 메뉴 묶음 단위로 모아 본다.
  - 목록: GET /api/vocs — 로그인 사용자가 권한 있는 프로젝트의 VOC를 모두 본다 (관리자는 전체).
    project=a,b로 메뉴 묶음만 고른다.
  - 올리기: POST /api/projects/{code}/vocs (그 메뉴의 멤버, viewer 이상)
  - 상태·답변: PUT /api/projects/{code}/vocs/{id} (그 메뉴의 담당자·관리자)
"""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.connectors import get_connectors
from app.core.auth import AuthUser, current_user, require_admin, require_project_role
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.core.models import AuditLog, Notice, Project, ProjectMember, User, Voc
from app.core.project import get_project
from app.core.schemas import OkResponse

router = APIRouter(prefix="/api", tags=["board"])
admin_router = APIRouter(prefix="/api/admin", tags=["admin"])

VocCategory = Literal["bug", "improve", "question", "etc"]
VocStatus = Literal["open", "in_progress", "done", "rejected"]


# ---------------------------------------------------------------- 공지사항
class NoticeOut(BaseModel):
    id: int
    title: str
    body: str
    pinned: bool
    author_name: str
    created_at: datetime
    updated_at: datetime | None


class NoticeIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=10_000)
    pinned: bool = False


async def _notices(s: AsyncSession, limit: int) -> list[NoticeOut]:
    rows = (await s.execute(
        select(Notice, User.name).join(User, User.id == Notice.created_by)
        .where(Notice.is_active.is_(True)).order_by(Notice.pinned.desc(), Notice.created_at.desc()).limit(limit)
    )).all()
    return [NoticeOut(id=n.id, title=n.title, body=n.body, pinned=n.pinned, author_name=name,
                      created_at=n.created_at, updated_at=n.updated_at) for n, name in rows]


@router.get("/notices", response_model=list[NoticeOut])
async def list_notices(_: AuthUser = Depends(current_user), s: AsyncSession = Depends(get_session),
                       limit: int = Query(50, ge=1, le=200)) -> list[NoticeOut]:
    """고정 공지 먼저, 그다음 최근 순."""
    return await _notices(s, limit)


@admin_router.post("/notices", response_model=NoticeOut)
async def create_notice(body: NoticeIn, actor: AuthUser = Depends(require_admin),
                        s: AsyncSession = Depends(get_session)) -> NoticeOut:
    # created_at을 직접 넣는다: server_default 값은 flush 뒤 읽으려면 다시 조회해야 한다 (async에서는 오류)
    n = Notice(title=body.title.strip(), body=body.body.strip(), pinned=body.pinned, created_by=actor.id,
               created_at=datetime.now(UTC))
    s.add(n)
    await s.flush()
    s.add(AuditLog(actor_id=actor.id, action="notice_create", target={"notice_id": n.id}, detail={"title": n.title}))
    await s.commit()
    return NoticeOut(id=n.id, title=n.title, body=n.body, pinned=n.pinned, author_name=actor.name,
                     created_at=n.created_at, updated_at=None)


async def _active_notice(s: AsyncSession, notice_id: int) -> Notice:
    n = await s.get(Notice, notice_id)
    if n is None or not n.is_active:
        raise AppError(ErrorCode.NOT_FOUND)
    return n


@admin_router.put("/notices/{notice_id}", response_model=OkResponse)
async def update_notice(notice_id: int, body: NoticeIn, actor: AuthUser = Depends(require_admin),
                        s: AsyncSession = Depends(get_session)) -> OkResponse:
    n = await _active_notice(s, notice_id)
    n.title, n.body, n.pinned = body.title.strip(), body.body.strip(), body.pinned
    n.updated_by, n.updated_at = actor.id, datetime.now(UTC)
    s.add(AuditLog(actor_id=actor.id, action="notice_update", target={"notice_id": n.id}, detail={"title": n.title}))
    await s.commit()
    return OkResponse()


@admin_router.delete("/notices/{notice_id}", response_model=OkResponse)
async def delete_notice(notice_id: int, actor: AuthUser = Depends(require_admin),
                        s: AsyncSession = Depends(get_session)) -> OkResponse:
    """내림: 화면에서만 빠지고 기록은 남는다."""
    n = await _active_notice(s, notice_id)
    n.is_active, n.updated_by, n.updated_at = False, actor.id, datetime.now(UTC)
    s.add(AuditLog(actor_id=actor.id, action="notice_delete", target={"notice_id": n.id}, detail={"title": n.title}))
    await s.commit()
    return OkResponse()


# ---------------------------------------------------------------- VOC
class VocOut(BaseModel):
    id: int
    project: str
    category: VocCategory
    title: str
    body: str
    status: VocStatus
    author_name: str
    author_emp_no: str
    created_at: datetime
    reply: str | None
    replied_by_name: str | None
    replied_at: datetime | None


class VocIn(BaseModel):
    category: VocCategory
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=10_000)


class VocUpdateIn(BaseModel):
    status: VocStatus
    reply: str | None = Field(default=None, max_length=10_000)


def _voc_query():  # noqa: ANN202
    author, replier = aliased(User), aliased(User)
    return (select(Voc, Project.code, author.name, author.emp_no, replier.name)
            .join(Project, Project.id == Voc.project_id)
            .join(author, author.id == Voc.user_id)
            .join(replier, replier.id == Voc.replied_by, isouter=True)
            .order_by(Voc.created_at.desc()))


def _voc_out(v: Voc, code: str, name: str, emp_no: str, replier: str | None) -> VocOut:
    return VocOut(id=v.id, project=code, category=v.category, title=v.title, body=v.body,  # type: ignore[arg-type]
                  status=v.status, author_name=name, author_emp_no=emp_no,  # type: ignore[arg-type]
                  created_at=v.created_at, reply=v.reply, replied_by_name=replier, replied_at=v.replied_at)


async def _project_id(s: AsyncSession, code: str) -> int:
    get_project(code)
    pid = await s.scalar(select(Project.id).where(Project.code == code))
    if pid is None:
        raise AppError(ErrorCode.NOT_FOUND)
    return pid


@router.get("/vocs", response_model=list[VocOut])
async def list_vocs(user: AuthUser = Depends(current_user), s: AsyncSession = Depends(get_session),
                    status: VocStatus | None = None,
                    project: str | None = Query(None, description="쉼표로 구분한 프로젝트 code")) -> list[VocOut]:
    """권한 있는 프로젝트의 VOC (같은 문의가 중복으로 올라오지 않게 멤버 모두가 본다). 관리자는 전체."""
    q = _voc_query().limit(1000)
    if not user.is_admin:
        q = q.where(Project.code.in_(list(user.roles)))
    if project:
        q = q.where(Project.code.in_([c for c in project.split(",") if c]))
    if status:
        q = q.where(Voc.status == status)
    return [_voc_out(*r) for r in (await s.execute(q)).all()]


@router.post("/projects/{code}/vocs", response_model=OkResponse)
async def create_voc(code: str, body: VocIn, user: AuthUser = Depends(require_project_role("viewer")),
                     s: AsyncSession = Depends(get_session)) -> OkResponse:
    pid = await _project_id(s, code)
    s.add(Voc(project_id=pid, user_id=user.id, category=body.category, title=body.title.strip(), body=body.body.strip()))
    await s.commit()
    # 담당자와 관리자에게 알림 (알림 실패는 등록을 막지 않는다: notifier가 처리)
    to = (await s.scalars(
        select(User.emp_no).outerjoin(ProjectMember, (ProjectMember.user_id == User.id) & (ProjectMember.project_id == pid))
        .where((ProjectMember.role == "manager") | User.is_admin.is_(True))
    )).all()
    await get_connectors().notifier.send(
        f"voc:{code}:{user.emp_no}:{body.title[:30]}", f"[VOC] {code} · {user.name}: {body.title}", sorted(set(to)), "info")
    return OkResponse()


@router.put("/projects/{code}/vocs/{voc_id}", response_model=OkResponse)
async def update_voc(code: str, voc_id: int, body: VocUpdateIn,
                     user: AuthUser = Depends(require_project_role("manager")),
                     s: AsyncSession = Depends(get_session)) -> OkResponse:
    pid = await _project_id(s, code)
    v = await s.get(Voc, voc_id)
    if v is None or v.project_id != pid:
        raise AppError(ErrorCode.NOT_FOUND)
    reply = (body.reply or "").strip() or None
    if reply != v.reply:
        v.reply, v.replied_by, v.replied_at = reply, user.id, datetime.now(UTC)
    v.status = body.status
    s.add(AuditLog(actor_id=user.id, action="voc_update", target={"project": code, "voc_id": v.id},
                   detail={"status": body.status}))
    await s.commit()
    return OkResponse()
