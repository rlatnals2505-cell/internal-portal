"""모든 /api 라우트가 인증·권한 의존성을 선언했는지 자동 검사한다.

담당자가 새 API를 추가하면서 권한 선언을 빠뜨리면 이 테스트가 실패한다.
판정 저장처럼 쓰기 API는 최소 judge, 관리 API는 관리자 권한이 필요하다.
"""

from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from app.main import app

PUBLIC = {"/api/health"}
WRITE_MIN_ROLE = {
    ("POST", "/api/projects/{code}/judgments"): "judge",
    ("POST", "/api/projects/{code}/batches/{job}/rerun"): "manager",
    ("POST", "/api/projects/{code}/access-requests/{request_id}/decide"): "manager",
    ("POST", "/api/projects/{code}/vocs"): "viewer",  # 프로젝트 멤버만 VOC를 올린다
    ("PUT", "/api/projects/{code}/vocs/{voc_id}"): "manager",  # 상태·답변은 담당자(관리자 포함)
}


def _auth_deps(dep: Dependant) -> list:
    found = []
    for sub in dep.dependencies:
        if getattr(sub.call, "_is_auth_dependency", False):
            found.append(sub.call)
        found.extend(_auth_deps(sub))
    return found


def _api_routes() -> list[APIRoute]:
    return [r for r in app.routes if isinstance(r, APIRoute) and r.path.startswith("/api")]


def test_every_api_route_declares_auth() -> None:
    missing = [f"{sorted(r.methods)} {r.path}" for r in _api_routes()
               if r.path not in PUBLIC and not _auth_deps(r.dependant)]
    assert not missing, f"권한 의존성이 없는 API: {missing}"


def test_admin_routes_require_admin() -> None:
    from app.core.auth import require_admin

    for r in _api_routes():
        if r.path.startswith("/api/admin"):
            assert require_admin in _auth_deps(r.dependant), r.path


def test_write_routes_require_min_role() -> None:
    import inspect

    for r in _api_routes():
        for method in r.methods:
            need = WRITE_MIN_ROLE.get((method, r.path))
            if not need:
                continue
            deps = _auth_deps(r.dependant)
            # require_project_role(min_role)이 만든 함수의 closure에서 min_role을 확인
            roles = [inspect.getclosurevars(d).nonlocals.get("min_role") for d in deps]
            assert need in roles, f"{method} {r.path} 는 {need} 이상이어야 합니다 (현재 {roles})"
