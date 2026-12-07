# [이슈 초안] `tests/test_permissions.py`가 아무 라우트도 검사하지 않고 통과한다

- 대상: 포털 관리자. `backend/tests/test_permissions.py`는 루트 `CLAUDE.md` 4절이 지정한 권한 안전장치라서, 프로젝트 담당자가 고치지 않는다.
- 심각도: 높음. 권한 선언이 빠진 API가 생겨도 CI가 막지 못한다. 지금 운영 코드에는 빠진 곳이 없다(아래 '확인 결과').
- 요청: 아래 '고칠 내용'대로 테스트를 고친다. 필요하면 FastAPI 버전 범위도 정한다.

## 문제

루트 `CLAUDE.md` 4절의 약속은 이렇다: "선언이 없으면 `tests/test_permissions.py`가 실패한다."
그런데 지금 이 테스트는 라우트를 하나도 찾지 못한 채 통과한다.

```python
def _api_routes() -> list[APIRoute]:
    return [r for r in app.routes if isinstance(r, APIRoute) and r.path.startswith("/api")]
```

**원인: FastAPI 0.16x에서 `include_router` 동작이 바뀌었다.**

- 예전에는 하위 라우터의 `APIRoute`를 `app.routes`에 복사해 넣었다.
- 지금은 `_IncludedRouter`(`original_router`, `include_context.prefix`)로 감싸서 넣는다.
- 그래서 `app.routes`에는 `APIRoute`가 하나도 없고, 검사할 목록이 비어 테스트 3개가 모두 그냥 통과한다.
- `backend/pyproject.toml`은 `fastapi>=0.115`로 상한이 없다. 설치 시점에 따라 이 문제가 생기기도 하고 안 생기기도 한다.

**확인한 환경:** FastAPI 0.165.1

| 항목 | 값 |
|---|---|
| `app.routes` 구성 | `_IncludedRouter` 5개, `Route` 4개 |
| `app.routes` 안의 `/api` `APIRoute` | 0개 |
| `api.router` 하나에 있는 `APIRoute` | 18개 |

**재현:** 권한 의존성이 없는 `GET /api/oops`를 임시로 붙인다.

| 테스트 | 결과 |
|---|---|
| 지금 `test_every_api_route_declares_auth` | 통과 (잡지 못함) |
| 아래처럼 고친 테스트 | 실패: `권한 의존성이 없는 API: ["['GET'] /api/oops"]` |

## 고칠 내용

1. **라우트 펼치기:** 감싼 라우터 안까지 펼쳐서 전체 경로(prefix 포함)와 `APIRoute`를 모은다. 예전 구조(`APIRoute`가 바로 들어 있는 경우)도 그대로 처리한다.
2. **찾은 수 하한 검사:** 라우트를 못 찾으면 모든 검사가 저절로 통과하는 구조라서, 찾은 수가 너무 적으면 실패하게 한다.
3. **표 항목 확인:** `WRITE_MIN_ROLE` 표의 항목에 해당하는 라우트가 실제로 있는지 확인한다. 지금은 경로가 바뀌어도 조용히 건너뛴다.

바꿀 부분 (나머지 `PUBLIC`, `WRITE_MIN_ROLE`, `_auth_deps`는 그대로):

```python
from collections.abc import Iterable, Iterator

MIN_API_ROUTES = 30  # 라우트를 못 찾으면 모든 검사가 '통과'해 버리므로, 찾은 수가 이보다 적으면 실패한다


def _walk(routes: Iterable, prefix: str = "") -> Iterator[tuple[str, APIRoute]]:
    """app.routes를 펼친다. FastAPI 0.16x부터 include_router는 라우트를 복사하지 않고
    _IncludedRouter(original_router, include_context.prefix)로 감싸서 넣는다."""
    for r in routes:
        inner = getattr(r, "original_router", None)
        if inner is not None:
            ctx = getattr(r, "include_context", None)
            yield from _walk(inner.routes, prefix + (getattr(ctx, "prefix", "") or ""))
        elif isinstance(r, APIRoute):
            yield prefix + r.path, r


def _api_routes() -> list[tuple[str, APIRoute]]:
    return [(path, r) for path, r in _walk(app.routes) if path.startswith("/api")]


def test_routes_are_found() -> None:
    assert len(_api_routes()) >= MIN_API_ROUTES, "API 라우트를 찾지 못했다. FastAPI 라우터 구조가 바뀌었는지 확인한다"


def test_every_api_route_declares_auth() -> None:
    missing = [f"{sorted(r.methods)} {path}" for path, r in _api_routes()
               if path not in PUBLIC and not _auth_deps(r.dependant)]
    assert not missing, f"권한 의존성이 없는 API: {missing}"


def test_admin_routes_require_admin() -> None:
    from app.core.auth import require_admin

    for path, r in _api_routes():
        if path.startswith("/api/admin"):
            assert require_admin in _auth_deps(r.dependant), path


def test_write_routes_require_min_role() -> None:
    import inspect

    routes = _api_routes()
    for (method, path), need in WRITE_MIN_ROLE.items():
        hit = [r for p, r in routes if p == path and method in r.methods]
        assert hit, f"WRITE_MIN_ROLE의 {method} {path} 라우트가 없다 (경로가 바뀌었으면 표도 고친다)"
        # require_project_role(min_role)이 만든 함수의 closure에서 min_role을 확인
        roles = [inspect.getclosurevars(d).nonlocals.get("min_role") for d in _auth_deps(hit[0].dependant)]
        assert need in roles, f"{method} {path} 는 {need} 이상이어야 합니다 (현재 {roles})"
```

`_walk`는 FastAPI 내부 속성(`original_router`, `include_context`)을 읽는다. 버전이 또 바뀌어 이 속성이 없어지면 `test_routes_are_found`가 실패하므로, 조용히 통과하는 일은 다시 생기지 않는다.

## 확인 결과 (고친 테스트로 지금 코드를 검사)

고친 테스트는 4개 모두 통과했다. 지금 운영 코드에는 권한 선언이 빠진 API가 없다.

| 항목 | 결과 |
|---|---|
| 찾은 `/api` 라우트 | 34개 |
| 권한 의존성 없는 라우트 | 없음 |
| `/api/admin`인데 `require_admin` 없는 라우트 | 없음 |
| `WRITE_MIN_ROLE` 5개 항목 | 모두 요구 역할 충족 |

표에 없는 쓰기 API 3개는 로그인한 사용자 누구나 쓰는 용도라 의도대로다. 셋 다 `current_user`를 선언했다.

- `POST /api/projects/{code}/access-requests` (권한 요청)
- `PUT /api/preferences/{scope}/{key}` (개인 설정)
- `POST /api/client-errors` (화면 오류 보고)

## 함께 정할 것

- **FastAPI 버전 범위:** `fastapi>=0.115` 대신 상한(예: `<0.170`)을 둘지 정한다. 사내 미러에 있는 버전 기준으로 고른다.
- **`docs/decisions/excel-export-decision.md`의 '권한 검사' 문구:** 엑셀 API 2개는 각자 테스트(`test_export.py`, `test_history_log.py`)가 `api.router`에서 직접 권한을 확인하므로 영향이 없다. 다른 새 API도 이 테스트가 고쳐지기 전까지는 각자 확인해야 한다.
