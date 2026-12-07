"""인증과 권한.

- SSO 처리는 백엔드가 하고 브라우저에는 HttpOnly 세션 쿠키만 둔다.
- 세션은 서버 측(core.sessions)에 저장한다. 마지막 활동 후 session_hours 지나면 만료.
- 모든 API는 current_user 또는 require_project_role(...)을 의존성으로 선언해야 한다 (tests/test_permissions.py).
- TODO(확인 필요): 회사 SSO 방식(OIDC/SAML)에 맞춰 sso_login / sso_callback 구현.
"""

import hashlib
import secrets
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import delete, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.connectors import get_connectors
from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.core.logging import set_log_project, set_log_user
from app.core.models import AuditLog, Project, ProjectMember, Session, User

Role = Literal["viewer", "judge", "manager"]
_ROLE_RANK = {"viewer": 1, "judge": 2, "manager": 3}
_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
CSRF_HEADER = "x-portal-request"  # 프론트 api.ts가 모든 변경 요청에 붙인다


@dataclass
class AuthUser:
    id: int
    emp_no: str
    name: str
    dept: str | None
    is_admin: bool
    roles: dict[str, Role] = field(default_factory=dict)

    def role_in(self, project_code: str) -> Role | None:
        if self.is_admin:
            return "manager"
        return self.roles.get(project_code)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def current_user(request: Request, s: AsyncSession = Depends(get_session)) -> AuthUser:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie)
    if not token:
        raise AppError(ErrorCode.UNAUTHENTICATED)
    if request.method in _UNSAFE and request.headers.get(CSRF_HEADER) != "1":
        raise AppError(ErrorCode.FORBIDDEN, "잘못된 요청입니다.")
    now = datetime.now(UTC)
    row = (await s.execute(
        select(Session, User).join(User, User.id == Session.user_id)
        .where(Session.id == _hash(token), Session.expires_at > now)
    )).first()
    if row is None:
        raise AppError(ErrorCode.UNAUTHENTICATED)
    sess, user = row
    if not user.is_active:
        raise AppError(ErrorCode.UNAUTHENTICATED, "비활성화된 사용자입니다.")
    # 활동 시 만료 연장 (10분 단위로만 갱신해서 쓰기를 줄인다)
    new_exp = now + timedelta(hours=settings.session_hours)
    if new_exp - sess.expires_at > timedelta(minutes=10):
        await s.execute(update(Session).where(Session.id == sess.id).values(expires_at=new_exp))
        await s.commit()
    roles = dict((await s.execute(
        select(Project.code, ProjectMember.role).join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.user_id == user.id)
    )).all())
    set_log_user(user.emp_no)
    return AuthUser(user.id, user.emp_no, user.name, user.dept, user.is_admin, roles)


current_user._is_auth_dependency = True  # type: ignore[attr-defined]


def require_project_role(min_role: Role):
    """경로 파라미터 {code}의 프로젝트에서 min_role 이상인지 확인한다."""

    async def dep(code: str, user: AuthUser = Depends(current_user)) -> AuthUser:
        set_log_project(code)
        role = user.role_in(code)
        if role is None or _ROLE_RANK[role] < _ROLE_RANK[min_role]:
            raise AppError(ErrorCode.FORBIDDEN, detail={"project": code, "required": min_role})
        return user

    dep._is_auth_dependency = True  # type: ignore[attr-defined]
    return dep


async def require_admin(user: AuthUser = Depends(current_user)) -> AuthUser:
    if not user.is_admin:
        raise AppError(ErrorCode.FORBIDDEN)
    return user


require_admin._is_auth_dependency = True  # type: ignore[attr-defined]


# ---------------------------------------------------------------- 로그인 처리
async def login_user(s: AsyncSession, emp_no: str, response: Response) -> None:
    """SSO 콜백(또는 local 로그인)에서 사번 확인 후 호출한다."""
    settings = get_settings()
    emp = (await get_connectors().emp.lookup([emp_no])).get(emp_no)
    if emp is not None and not emp.is_active:
        raise AppError(ErrorCode.FORBIDDEN, "퇴사 또는 비활성 사용자입니다.")
    user = await s.scalar(select(User).where(User.emp_no == emp_no))
    now = datetime.now(UTC)
    is_bootstrap_admin = emp_no in settings.admin_emp_nos
    if user is None:
        user = User(emp_no=emp_no, name=emp.name if emp else emp_no, dept=emp.dept if emp else None,
                    is_admin=is_bootstrap_admin, last_login_at=now)
        s.add(user)
        await s.flush()
    else:
        if emp is not None:  # emp 조회 실패 시 기존 정보 유지 (다음 동기화 때 채움)
            user.name, user.dept = emp.name, emp.dept
        user.last_login_at = now
        user.is_admin = user.is_admin or is_bootstrap_admin
    token = secrets.token_urlsafe(32)
    await s.execute(insert(Session).values(
        id=_hash(token), user_id=user.id, expires_at=now + timedelta(hours=settings.session_hours)))
    await s.execute(insert(AuditLog).values(actor_id=user.id, action="login", target={"emp_no": emp_no}))
    await s.commit()
    response.set_cookie(
        settings.session_cookie, token, httponly=True, secure=settings.env != "local", samesite="lax",
        max_age=settings.session_hours * 3600, path="/",
    )


router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/login")
async def sso_login(next: str = "/") -> RedirectResponse:
    settings = get_settings()
    if not next.startswith("/") or next.startswith("//") or "\\" in next:
        next = "/"  # 외부 주소로 보내는 리다이렉트(open redirect) 방지: 앱 내부 경로만 허용
    if settings.enable_local_login:
        return RedirectResponse(f"/login?next={quote(next, safe='')}")
    # TODO(확인 필요): OIDC면 Authlib로 authorize_redirect, SAML이면 pysaml2 AuthnRequest
    raise AppError(ErrorCode.INTERNAL_ERROR, "SSO가 아직 설정되지 않았습니다.")


@router.get("/callback")
async def sso_callback(request: Request, s: AsyncSession = Depends(get_session)) -> RedirectResponse:
    # TODO(확인 필요): SSO 응답 검증 → 사번 추출 → login_user(s, emp_no, response)
    raise AppError(ErrorCode.INTERNAL_ERROR, "SSO가 아직 설정되지 않았습니다.")


class LocalLoginIn(BaseModel):
    emp_no: str


@router.post("/local-login")
async def local_login(body: LocalLoginIn, response: Response, s: AsyncSession = Depends(get_session)) -> dict:
    """env=local 전용 가짜 로그인. 다른 환경에서는 설정 검증 단계에서 앱이 시작되지 않는다."""
    if not get_settings().enable_local_login:
        raise AppError(ErrorCode.NOT_FOUND)
    await login_user(s, body.emp_no.strip(), response)
    return {"ok": True}


@router.post("/logout")
async def logout(request: Request, response: Response, s: AsyncSession = Depends(get_session)) -> dict:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie)
    if token:
        await s.execute(delete(Session).where(Session.id == _hash(token)))
        await s.commit()
    response.delete_cookie(settings.session_cookie, path="/")
    return {"ok": True}
