import pytest

from app.connectors.starrocks import render_sql, sql_literal
from app.core.project import discover_projects
from app.core.target_key import make_target_key, parse_target_key


def test_target_key_normalized() -> None:
    assert make_target_key({"wafer": 5, "lot": " a123 "}) == "LOT=A123|WAFER=5"
    assert make_target_key({"lot": "A123", "wafer": 5.0, "x": 1}, ["lot", "wafer"]) == "LOT=A123|WAFER=5"
    assert parse_target_key("LOT=A123|WAFER=5") == {"lot": "A123", "wafer": "5"}


@pytest.mark.parametrize("bad", [{"lot": None}, {"lot": ""}, {"lot": "A|B"}, {"lot": "A=B"}])
def test_target_key_rejects_bad_values(bad: dict) -> None:
    with pytest.raises(ValueError):
        make_target_key(bad)


def test_sql_literal_escapes_quotes() -> None:
    assert sql_literal("A'; DROP TABLE x; --") == "'A''; DROP TABLE x; --'"
    assert sql_literal(["A", "B"]) == "('A', 'B')"
    assert render_sql("WHERE lot = :lot AND ts::date > :d", {"lot": "A1", "d": 3}) == "WHERE lot = 'A1' AND ts::date > 3"


def test_render_sql_requires_all_params() -> None:
    with pytest.raises(ValueError):
        render_sql("WHERE lot = :lot", {})


def test_projects_discovered_and_valid() -> None:
    registry = discover_projects()
    assert "change_point" in registry
    for code, m in registry.items():
        p = m.project
        assert p.code == code
        assert p.default_color_by in p.color_by, f"{code}: default_color_by가 color_by에 없습니다"
        if p.kind == "dashboard":  # 판정 없음: 판정 코드·키가 없고 load_data/build_dashboard가 있다
            assert not p.result_codes and not p.target_key_fields, f"{code}: 대시보드형에 판정 설정이 있습니다"
            assert m.load_data and m.build_dashboard
            continue
        assert p.result_codes, f"{code}: 판정 코드가 없습니다"
        cols = {c.name for c in p.columns}
        assert set(p.target_key_fields) <= cols, f"{code}: target_key_fields가 columns에 없습니다"


def test_dashboard_project_has_no_judgment_api() -> None:
    """대시보드형 프로젝트에 판정 API(리스트·상세·판정·이력)를 부르면 NOT_FOUND, 반대도 마찬가지."""
    from app.core.errors import AppError
    from app.core.project import get_project

    dash = next(c for c, m in discover_projects().items() if m.project.kind == "dashboard")
    with pytest.raises(AppError) as e:
        get_project(dash, "judgment")
    assert e.value.code == "NOT_FOUND"
    with pytest.raises(AppError):
        get_project("change_point", "dashboard")
    assert get_project(dash, "dashboard").project.kind == "dashboard"
