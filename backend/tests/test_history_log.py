"""판정 이력 목록·엑셀 (GET /api/projects/{code}/judgments, /history/export). DB 없이 저장소를 바꿔 끼운다."""

import inspect
import io
from datetime import UTC, datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

import pytest
from fastapi.routing import APIRoute
from openpyxl import load_workbook
from starlette.requests import Request

from app.core import api
from app.core.errors import AppError
from app.core.export import MAX_ROWS
from app.core.project import get_project
from app.repositories.base import LogQuery, LogRecord, key_has_part

CODE = "change_point"  # 판정 단계(Inline·수율)가 있는 판정형 프로젝트
KST = timezone(timedelta(hours=9))


def _request(qs: str) -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": qs.encode()})


def _rec(key: str, at: datetime, code: str = "OK", by: str = "홍길동", comment: str | None = None,
         action: str = "create", version: int = 1) -> LogRecord:
    attrs = dict(kv.lower().split("=", 1) for kv in key.split("|"))
    attrs = {k: v for k, v in attrs.items() if k != "stage"} | ({"stage": "YIELD"} if "STAGE=YIELD" in key else {})
    return LogRecord(key, {k.lower(): v.upper() for k, v in attrs.items()}, action, code, comment, by, at, version)


T0 = datetime(2026, 12, 5, 1, 0, tzinfo=UTC)  # KST 12-05 10:00
RECS = [
    _rec("PUB_NO=PUB-00001", T0, comment="=HYPERLINK(1)"),
    _rec("PUB_NO=PUB-00001|STAGE=YIELD", T0 + timedelta(hours=1), "NG", "김철수"),
    _rec("PUB_NO=PUB-00002", T0 + timedelta(hours=2), "HOLD", action="update", version=2),
]


class FakeRepo:
    """PgJudgmentRepo.log와 같은 규칙을 메모리에서 적용한다 (판정 키 조각은 key_has_part)."""

    last: LogQuery | None = None

    def __init__(self, _s: Any) -> None: ...

    async def log(self, _code: str, q: LogQuery) -> list[LogRecord]:
        FakeRepo.last = q
        out = [r for r in RECS
               if (q.since is None or r.judged_at >= q.since) and (q.until is None or r.judged_at < q.until)
               and (not q.result_code or r.result_code == q.result_code)
               and (not q.judged_by or q.judged_by.lower() in r.judged_by_name.lower())
               and (not q.q or q.q.lower() in r.target_key.lower())
               and all(key_has_part(r.target_key, p) for p in q.key_has)
               and not any(all(key_has_part(r.target_key, p) for p in g) for g in q.key_lacks)]
        return sorted(out, key=lambda r: r.judged_at, reverse=True)[: q.limit]


class FakeSession:
    def __init__(self) -> None:
        self.added: list[Any] = []

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def commit(self) -> None: ...


class FakeUser:
    id, name, emp_no = 7, "홍길동", "E001"


@pytest.fixture(autouse=True)
def _repo(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(api, "PgJudgmentRepo", FakeRepo)


async def _log(qs: str) -> list[Any]:
    return await api.judgment_log(CODE, _request(qs), FakeUser(), FakeSession())  # type: ignore[arg-type]


def test_key_has_part_matches_whole_segments_only() -> None:
    assert key_has_part("PUB_NO=P1|STAGE=YIELD", "STAGE=YIELD")
    assert not key_has_part("PUB_NO=P1|STAGE=YIELDX", "STAGE=YIELD")
    assert not key_has_part("XSTAGE=YIELD", "STAGE=YIELD")


async def test_dates_are_kst_days_with_exclusive_end() -> None:
    await _log("from=2026-12-05&to=2026-12-06")
    q = FakeRepo.last
    assert q is not None and q.limit == api.LOG_LIMIT
    assert q.since == datetime(2026, 12, 5, tzinfo=KST) and q.until == datetime(2026, 12, 6, tzinfo=KST)
    # KST 12-05 0시 = UTC 12-04 15시: UTC 날짜로 자르면 오전 9시 전 판정이 전날로 빠진다
    assert q.since.astimezone(UTC) == datetime(2026, 12, 4, 15, tzinfo=UTC)


async def test_rows_carry_stage_and_newest_first() -> None:
    rows = await _log("from=2026-12-05&to=2026-12-06")
    assert [(r.target_key, r.stage) for r in rows] == [
        ("PUB_NO=PUB-00002", "main"), ("PUB_NO=PUB-00001|STAGE=YIELD", "yield"), ("PUB_NO=PUB-00001", "main")]


@pytest.mark.parametrize(("qs", "keys"), [
    ("stage=yield", ["PUB_NO=PUB-00001|STAGE=YIELD"]),
    ("stage=main", ["PUB_NO=PUB-00002", "PUB_NO=PUB-00001"]),  # 기본 단계 = 다른 단계 키가 아닌 것
    ("result_code=NG", ["PUB_NO=PUB-00001|STAGE=YIELD"]),
    (f"judged_by={quote('철수')}", ["PUB_NO=PUB-00001|STAGE=YIELD"]),
    ("q=00002", ["PUB_NO=PUB-00002"]),
])
async def test_filters(qs: str, keys: list[str]) -> None:
    rows = await _log(f"from=2026-12-05&to=2026-12-06&{qs}")
    assert [r.target_key for r in rows] == keys


@pytest.mark.parametrize("qs", ["from=2026-13-01", "from=2026-12-06&to=2026-12-01", "from=2025-01-01&to=2026-12-01",
                                "result_code=NOPE", "stage=nope"])
async def test_rejects_bad_conditions(qs: str) -> None:
    with pytest.raises(AppError) as e:
        await _log(qs)
    assert e.value.status == 422


def _sheet(content: bytes, name: str = "목록") -> list[tuple]:
    return list(load_workbook(io.BytesIO(content))[name].iter_rows(values_only=True))


async def test_export_matches_list_and_logs_once() -> None:
    s = FakeSession()
    qs = "from=2026-12-05&to=2026-12-06"
    res = await api.export_history(CODE, _request(qs), FakeUser(), s)  # type: ignore[arg-type]
    assert "filename*=UTF-8''" in res.headers["content-disposition"] and "%ED%8C%90%EC%A0%95%EC%9D%B4%EB%A0%A5" in \
        res.headers["content-disposition"]  # '판정이력'
    data = _sheet(res.body)
    p = get_project(CODE).project
    assert data[0] == ("판정일시 (KST)", "단계", "PUB No", "구분", "결과", "판정자", "코멘트", "버전")
    assert [r[2] for r in data[1:]] == ["PUB-00002", "PUB-00001", "PUB-00001"]  # 목록과 같은 순서
    first = data[3]
    assert first[0] == datetime(2026, 12, 5, 10, 0)  # UTC 01:00 → KST 10:00
    assert first[1] == p.default_stage_label and data[2][1] == "수율 판정"
    assert first[3] == "신규" and data[1][3] == "수정"
    assert first[4] == "이상 없음" and first[6] == "'=HYPERLINK(1)"  # 수식 주입 방지
    assert isinstance(first[7], int)
    cond = dict(_sheet(res.body, "조건"))
    assert cond["화면"] == "판정 이력" and cond["행 수"] == "3" and "2026-12-05 ~ 2026-12-06" in cond["판정일 (KST)"]
    assert len(s.added) == 1
    log = s.added[0]
    assert log.action == "export_history" and log.target == {"project": CODE}
    assert log.detail == {"filters": {"from": "2026-12-05", "to": "2026-12-06"}, "rows": 3}


async def test_export_allows_more_than_screen_but_not_over_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    many = [_rec(f"PUB_NO=P{i}", T0) for i in range(MAX_ROWS)]
    monkeypatch.setattr("tests.test_history_log.RECS", many)
    res = await api.export_history(CODE, _request("from=2026-12-05&to=2026-12-06"), FakeUser(), FakeSession())  # type: ignore[arg-type]
    assert len(_sheet(res.body)) == MAX_ROWS + 1
    monkeypatch.setattr("tests.test_history_log.RECS", [*many, _rec("PUB_NO=PX", T0)])
    s = FakeSession()
    with pytest.raises(AppError) as e:
        await api.export_history(CODE, _request("from=2026-12-05&to=2026-12-06&q=P"), FakeUser(), s)  # type: ignore[arg-type]
    assert e.value.status == 422 and not s.added
    assert FakeRepo.last is not None and FakeRepo.last.limit == MAX_ROWS + 1  # 화면 500건 상한은 엑셀에 적용하지 않는다


@pytest.mark.parametrize("path", ["/api/projects/{code}/judgments", "/api/projects/{code}/history/export"])
def test_routes_require_viewer(path: str) -> None:
    route = next(r for r in api.router.routes if isinstance(r, APIRoute) and r.path == path and "GET" in r.methods)
    deps = [d.call for d in route.dependant.dependencies if getattr(d.call, "_is_auth_dependency", False)]
    assert [inspect.getclosurevars(d).nonlocals.get("min_role") for d in deps] == ["viewer"]
