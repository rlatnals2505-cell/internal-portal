"""VOC 목록(GET /api/vocs): 권한 있는 프로젝트만 보이고, 관리자는 전체를 본다."""

import pytest

from app.core import board
from app.core.auth import AuthUser


class CapturingSession:
    """실행된 SQL만 기록하고 빈 결과를 돌려준다."""

    def __init__(self) -> None:
        self.sql = ""

    async def execute(self, stmt):  # noqa: ANN001, ANN201
        self.sql = str(stmt.compile(compile_kwargs={"literal_binds": True}))

        class _R:
            def all(self) -> list:
                return []

        return _R()


def _user(is_admin: bool, roles: dict) -> AuthUser:
    return AuthUser(id=1, emp_no="100001", name="tester", dept=None, is_admin=is_admin, roles=roles)


@pytest.mark.asyncio
async def test_member_sees_only_own_projects() -> None:
    s = CapturingSession()
    await board.list_vocs(_user(False, {"auto_beta": "viewer", "auto_gamma": "judge"}), s, None, None)  # type: ignore[arg-type]
    assert "IN ('auto_beta', 'auto_gamma')" in s.sql


@pytest.mark.asyncio
async def test_member_without_projects_sees_nothing() -> None:
    s = CapturingSession()
    await board.list_vocs(_user(False, {}), s, None, None)  # type: ignore[arg-type]
    assert "1 != 1" in s.sql  # 빈 IN: 항상 거짓


@pytest.mark.asyncio
async def test_admin_sees_all_and_group_filter_applies() -> None:
    s = CapturingSession()
    await board.list_vocs(_user(True, {}), s, "done", "idx_a,idx_d")  # type: ignore[arg-type]
    assert "IN ('idx_a', 'idx_d')" in s.sql
    assert "'done'" in s.sql
    assert s.sql.count(" IN (") == 1  # 관리자는 권한 조건이 없다


def test_list_route_requires_login() -> None:
    route = next(r for r in board.router.routes if getattr(r, "path", "") == "/api/vocs")
    assert any(getattr(d.call, "_is_auth_dependency", False) for d in route.dependant.dependencies)
