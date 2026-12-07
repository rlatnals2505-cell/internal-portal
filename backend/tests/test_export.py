"""엑셀 내보내기 (docs/decisions/excel-export-decision.md 4절 검증 항목)"""

import io
from datetime import UTC, datetime
from typing import Any
from urllib.parse import unquote

import pytest
from openpyxl import load_workbook
from starlette.requests import Request

from app.core import api
from app.core.errors import AppError
from app.core.export import (
    MAX_ROWS,
    ExportContext,
    build_workbook,
    content_disposition,
    file_name,
    filter_rows,
    parse_query,
    safe_text,
    sort_rows,
)
from app.core.project import Filter, Project
from app.core.schemas import ColumnSpec, ResultCodeSpec

PROJECT = Project(
    code="demo", name="데모 판정", category="t", refresh_mode="daily",
    target_key_fields=["lot"],
    columns=[
        ColumnSpec(name="lot", label="LOT"),
        ColumnSpec(name="eqp", label="장비"),
        ColumnSpec(name="thk", label="두께", kind="number", digits=2),
        ColumnSpec(name="ts", label="측정일시", kind="date"),
        ColumnSpec(name="secret", label="내부값", exportable=False),
    ],
    filters=[Filter(name="period", label="기간", kind="date_range", server=True),
             Filter(name="eqp", label="장비", kind="multi_select")],
    result_codes=[ResultCodeSpec(code="OK", label="정상"), ResultCodeSpec(code="NG", label="이상")],
)


def _j(code: str, by: str = "홍길동") -> dict[str, Any]:
    return {"result_code": code, "comment": None, "judged_by_name": by, "judged_at": "2026-12-01T00:00:00Z", "version": 1}


ROWS: list[dict[str, Any]] = [
    {"lot": "L10", "eqp": "EQ2", "thk": 1.5, "ts": "2026-12-01T15:30:00.000Z", "secret": "x", "target_key": "lot=L10",
     "judgment": None},
    {"lot": "L2", "eqp": "EQ10", "thk": -0.25, "ts": "2026-12-01T00:00:00.000Z", "secret": "y", "target_key": "lot=L2",
     "judgment": _j("NG")},
    {"lot": "L1", "eqp": "EQ2", "thk": None, "ts": None, "secret": "z", "target_key": "lot=L1", "judgment": None},
    {"lot": "=1+1", "eqp": "@SUM(A1)", "thk": 3.0, "ts": "2026-12-02T10:00:00", "secret": "w", "target_key": "lot==1+1",
     "judgment": _j("OK", "-김")},
]


def _q(**params: str):
    return parse_query(PROJECT, params)


def _ctx() -> ExportContext:
    return ExportContext(project=PROJECT, kind="items", user_name="홍길동", user_emp_no="E001",
                         server_filters={"from": "2026-11-01", "to": "2026-12-01"},
                         now=datetime(2026, 12, 6, 0, 5, tzinfo=UTC))


def _sheet(content: bytes, name: str = "목록") -> list[tuple]:
    return list(load_workbook(io.BytesIO(content))[name].iter_rows(values_only=True))


# ---------------------------------------------------------------- 허용 목록
def test_default_columns_follow_screen_order_without_unexportable() -> None:
    assert _q().columns == ["lot", "eqp", "thk", "ts", "_judgment", "_judged_by"]


@pytest.mark.parametrize("params", [{"sort": "secret"}, {"sort": "-nope"}, {"columns": "lot,secret"},
                                    {"columns": "lot,1;drop"}, {"status": "XX"}])
def test_rejects_values_outside_allow_list(params: dict[str, str]) -> None:
    with pytest.raises(AppError) as e:
        _q(**params)
    assert e.value.status == 422


# ---------------------------------------------------------------- 화면과 같은 좁히기·정렬
def keys(rows: list[dict[str, Any]]) -> list[str]:
    return [r["lot"] for r in rows]


def test_status_default_is_unjudged_like_screen() -> None:
    assert keys(filter_rows(ROWS, _q())) == ["L10", "L1"]
    assert keys(filter_rows(ROWS, _q(status="all"))) == ["L10", "L2", "L1", "=1+1"]
    assert keys(filter_rows(ROWS, _q(status="NG"))) == ["L2"]


def test_narrow_and_search_match_screen_rules() -> None:
    assert keys(filter_rows(ROWS, _q(status="all", eqp="EQ2"))) == ["L10", "L1"]
    # 검색은 화면처럼 표에 없는 값(target_key 등)도 보고, 대소문자를 가리지 않고, 판정 객체는 보지 않는다
    assert keys(filter_rows(ROWS, _q(status="all", q="LOT=l2"))) == ["L2"]
    assert keys(filter_rows(ROWS, _q(status="all", q="홍길동"))) == []
    # 숫자는 JS String()과 같은 글자로 비교한다: 3.0 → "3"
    assert keys(filter_rows(ROWS, _q(status="all", q="3.0"))) == []


def test_sort_natural_numeric_and_empty_last() -> None:
    rows = filter_rows(ROWS, _q(status="all"))
    assert keys(sort_rows(rows, _q(sort="eqp"))) == ["=1+1", "L10", "L1", "L2"]  # @SUM < EQ2 < EQ10
    assert keys(sort_rows(rows, _q(sort="-thk"))) == ["=1+1", "L10", "L2", "L1"]  # 빈 값은 맨 뒤
    assert keys(sort_rows(rows, _q(sort="thk"))) == ["L2", "L10", "=1+1", "L1"]
    assert keys(sort_rows(rows, _q(sort="lot"))) == ["=1+1", "L1", "L2", "L10"]
    assert keys(sort_rows(rows, _q(sort="_judgment"))) == ["L2", "=1+1", "L10", "L1"]  # 미판정은 맨 뒤


# ---------------------------------------------------------------- 파일 내용
def test_workbook_cells() -> None:
    q = _q(status="all", sort="lot")
    rows = sort_rows(filter_rows(ROWS, q), q)
    content = build_workbook(rows, q, _ctx())
    wb = load_workbook(io.BytesIO(content))
    ws = wb["목록"]
    data = list(ws.iter_rows(values_only=True))
    assert data[0] == ("LOT", "장비", "두께", "측정일시 (KST)", "판정", "판정자")
    # 수식 주입: 글자로 저장 (앞에 '). 숫자 음수는 숫자 그대로
    assert data[1][:2] == ("'=1+1", "'@SUM(A1)") and data[1][5] == "'-김"
    assert ws["A2"].data_type == "s"
    l2 = next(r for r in data if r[0] == "L2")
    assert l2[2] == -0.25 and isinstance(l2[2], float)
    assert ws.cell(row=data.index(l2) + 1, column=3).number_format == "0.00"
    # 시간대: UTC → KST, 시간대 없는 값은 UTC로 본다
    assert l2[3] == datetime(2026, 12, 1, 9, 0)
    assert data[1][3] == datetime(2026, 12, 2, 19, 0)
    l10 = next(r for r in data if r[0] == "L10")
    assert l10[3] == datetime(2026, 12, 2, 0, 30)
    # 판정은 색이 아닌 label 글자, 미판정은 빈칸
    assert l2[4] == "이상" and data[1][4] == "정상" and l10[4] is None
    assert ws.freeze_panes == "A2" and ws.auto_filter.ref == "A1:F5"
    assert ws["A1"].font.b


def test_condition_sheet() -> None:
    q = _q(status="NG", q="L", sort="-thk", eqp="EQ2,EQ10")
    cond = dict(_sheet(build_workbook([], q, _ctx()), "조건"))
    assert cond["프로젝트"] == "데모 판정 (demo)"
    assert cond["기간"] == "2026-11-01 ~ 2026-12-01"
    assert cond["판정 상태"] == "이상" and cond["장비"] == "EQ2, EQ10" and cond["검색어"] == "L"
    assert cond["정렬"] == "두께 내림차순" and cond["행 수"] == "0"
    assert cond["내려받은 사람"] == "홍길동 (E001)" and cond["내려받은 시각 (KST)"] == "2026-12-06 09:05"


def test_selected_columns_only() -> None:
    q = _q(status="all", columns="thk,lot")
    assert _sheet(build_workbook(ROWS[:1], q, _ctx()))[0] == ("두께", "LOT")


@pytest.mark.parametrize("text", ["=1+1", "+1", "-2", "@SUM(A1)", "\tx", "\nx", "\rx"])
def test_safe_text_escapes_formula_starts(text: str) -> None:
    assert safe_text(text) == "'" + text
    assert safe_text("1-2") == "1-2"


def test_file_name_and_header() -> None:
    name = file_name("변경점 관리", "items", datetime(2026, 12, 5, 23, 59, tzinfo=UTC))
    assert name == "변경점_관리_판정대상_20261206_0859.xlsx"
    h = content_disposition(name)
    assert h.startswith('attachment; filename="') and unquote(h.split("UTF-8''")[1]) == name
    h.encode("latin-1")  # 헤더는 latin-1로 보낼 수 있어야 한다


# ---------------------------------------------------------------- API (DB 없이: 행 조회와 세션을 바꿔 끼운다)
class FakeSession:
    def __init__(self) -> None:
        self.added: list[Any] = []
        self.commits = 0

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def commit(self) -> None:
        self.commits += 1


class FakeUser:
    id, name, emp_no = 7, "홍길동", "E001"


def _request(qs: str) -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": qs.encode()})


@pytest.fixture
def judgment_code() -> str:
    from app.core.project import discover_projects

    return next(c for c, m in discover_projects().items() if m.project.kind == "judgment")


async def test_export_endpoint_matches_list_and_writes_one_audit_log(monkeypatch, judgment_code: str) -> None:
    from app.core.project import get_project

    p = get_project(judgment_code).project
    first = p.columns[0].name
    rows = [{c.name: f"v{i}" for c in p.columns} | {"target_key": f"k{i}", "judgment": None} for i in (3, 1, 2)]

    async def fake_rows(*_a, **_k):
        return None, [dict(r) for r in rows]

    monkeypatch.setattr(api, "_item_rows", fake_rows)
    s = FakeSession()
    res = await api.export_items(judgment_code, _request(f"sort=-{first}&q=v"), FakeUser(), s)  # type: ignore[arg-type]

    assert res.media_type.startswith("application/vnd.openxmlformats")
    assert "filename*=UTF-8''" in res.headers["content-disposition"]
    data = _sheet(res.body)
    assert [r[0] for r in data[1:]] == ["v3", "v2", "v1"]  # 화면 정렬(-first)과 같은 순서
    assert len(s.added) == 1 and s.commits == 1
    log = s.added[0]
    assert log.action == "export_items" and log.target == {"project": judgment_code} and log.actor_id == 7
    assert log.detail["rows"] == 3 and log.detail["filters"]["sort"] == f"-{first}"


async def test_export_endpoint_rejects_over_limit(monkeypatch, judgment_code: str) -> None:
    async def fake_rows(*_a, **_k):
        return None, [{"target_key": str(i), "judgment": None} for i in range(MAX_ROWS + 1)]

    monkeypatch.setattr(api, "_item_rows", fake_rows)
    s = FakeSession()
    with pytest.raises(AppError) as e:
        await api.export_items(judgment_code, _request("status=all"), FakeUser(), s)  # type: ignore[arg-type]
    assert e.value.status == 422 and "10,000" in e.value.message
    assert not s.added  # 거절된 요청은 기록하지 않는다 (파일이 나가지 않았다)


async def test_export_endpoint_allows_exactly_limit(monkeypatch, judgment_code: str) -> None:
    async def fake_rows(*_a, **_k):
        return None, [{"target_key": str(i), "judgment": None} for i in range(MAX_ROWS)]

    monkeypatch.setattr(api, "_item_rows", fake_rows)
    res = await api.export_items(judgment_code, _request("status=all"), FakeUser(), FakeSession())  # type: ignore[arg-type]
    assert len(_sheet(res.body)) == MAX_ROWS + 1


def test_export_route_requires_viewer() -> None:
    import inspect

    from fastapi.routing import APIRoute

    route = next(r for r in api.router.routes if isinstance(r, APIRoute) and r.path == "/api/projects/{code}/items/export")
    deps = [d.call for d in route.dependant.dependencies if getattr(d.call, "_is_auth_dependency", False)]
    assert [inspect.getclosurevars(d).nonlocals.get("min_role") for d in deps] == ["viewer"]
