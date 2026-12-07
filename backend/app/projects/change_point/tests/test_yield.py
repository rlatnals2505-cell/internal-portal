"""변경점 수율 판정 단계: 예정일, 최종 상태 합치기, 수율 요약 → 줄, 가짜 데이터 경우별 결과, 리스트–팝업 일치."""

from datetime import date, timedelta

import pandas as pd
import pytest

from app.connectors import get_connectors
from app.core.project import ProjectContext, get_project
from app.projects.change_point import yield_stage as ys

CODE = "change_point"
AT = pd.Timestamp("2026-11-01T00:00:00Z")


@pytest.fixture
def yctx() -> ProjectContext:
    p = get_project(CODE).project
    return ProjectContext(project=p.stage_view("yield"), connectors=get_connectors(), stage="yield")


@pytest.mark.parametrize(("first", "yld", "final"), [
    ("NG", None, "이상 있음"), ("NG", "OK", "이상 있음"), ("OK", "NG", "이상 있음"),
    ("HOLD", "OK", "재확인"), ("OK", "HOLD", "재확인"), ("NG", "HOLD", "이상 있음"),
    (None, None, "Inline 대기"), (None, "OK", "Inline 대기"), ("OK", None, "수율 대기"), ("OK", "OK", "이상 없음"),
])
def test_final_status_table(first: str | None, yld: str | None, final: str) -> None:
    assert ys.final_status(first, yld) == final


def test_due_date_and_yield_status() -> None:
    assert ys.due_date(AT, 21, 14) == date(2026, 12, 6)
    assert ys.due_date(AT, None, 14) is None
    labels = {"OK": "이상 없음"}
    today = date(2026, 12, 1)
    assert ys.yield_status(None, date(2026, 12, 6), today, labels) == "대기 · 12-06 (D-5)"
    assert ys.yield_status(None, date(2026, 12, 1), today, labels) == "판정 가능"
    assert ys.yield_status("OK", date(2026, 12, 6), today, labels) == "이상 없음"
    assert ys.yield_status(None, None, today, labels) == "예정일 없음"
    # 예정일은 지났지만 수집률이 모자라면 '수집 중'
    assert ys.yield_status(None, date(2026, 11, 28), today, labels, ready=False, rate=0.634) == "수집 중 · 63%"
    assert ys.yield_status(None, date(2026, 11, 28), today, labels, ready=True, rate=0.9) == "판정 가능"


def test_collection_rate_and_ready() -> None:
    w = {"pre_eqp": "EQ01", "pre_rcp": "RCP1", "pre_chamber": "CH-A", "bin": None, "bin_count": None}
    rows = [{**w, "lot": "B", "wafer": 1, "passed_at": AT - pd.Timedelta(days=1), "total_die": None, "good_die": None}]
    rows += [{**w, "lot": f"A{i}", "wafer": 1, "passed_at": AT + pd.Timedelta(days=1),
              "total_die": 100 if i < 3 else None, "good_die": 90 if i < 3 else None} for i in range(4)]
    rows += [{**w, "lot": "LATE", "wafer": 1, "passed_at": AT + pd.Timedelta(days=20), "total_die": None,
              "good_die": None}]  # 변경 후 비교 기간(14일) 밖
    summary = pd.DataFrame(rows)
    assert ys.collection_rate(summary, AT, 14) == 0.75  # 변경 전 Wafer와 기간 밖 Wafer는 세지 않는다
    assert ys.collection_rate(summary[summary["lot"] == "B"], AT, 14) is None
    assert len(ys.yield_long(summary, AT, 5)) == 3  # 수율 없는 Wafer는 줄에 들어가지 않는다

    due = date(2026, 12, 1)
    assert not ys.is_ready(due, date(2026, 11, 30), 1.0, 0.8, 7)  # 예정일 전
    assert not ys.is_ready(due, date(2026, 12, 3), 0.75, 0.8, 7)  # 수집 중
    assert ys.is_ready(due, date(2026, 12, 3), 0.8, 0.8, 7)
    assert ys.is_ready(due, date(2026, 12, 8), 0.1, 0.8, 7)  # 예정일 + 7일이 지나면 수집률과 관계없이
    assert ys.is_ready(due, date(2026, 12, 8), None, 0.8, 7)
    assert not ys.is_ready(None, date(2026, 12, 8), 1.0, 0.8, 7)


def test_yield_long_rates_zero_fill_and_bin_order() -> None:
    w = {"pre_eqp": "EQ01", "pre_rcp": "RCP1", "pre_chamber": "CH-A", "total_die": 100}
    before, after = AT - pd.Timedelta(days=1), AT + pd.Timedelta(days=1)
    summary = pd.DataFrame([
        {**w, "lot": "L1", "wafer": 1, "passed_at": before, "good_die": 90, "bin": "A", "bin_count": 6},
        {**w, "lot": "L1", "wafer": 1, "passed_at": before, "good_die": 90, "bin": "B", "bin_count": 4},
        {**w, "lot": "L2", "wafer": 1, "passed_at": after, "good_die": 85, "bin": "B", "bin_count": 15},  # A 없음 → 0
        {**w, "lot": "L3", "wafer": 1, "passed_at": after, "good_die": 100, "bin": None, "bin_count": 0},  # 불량 없음
    ])
    out = ys.yield_long(summary, AT, top=5)
    y = out[out["kind"] == "yield"].set_index("lot")["value"]
    assert y.to_dict() == {"L1": 90.0, "L2": 85.0, "L3": 100.0}
    a = out[out["item"] == "A"].set_index("lot")["value"]
    assert a.to_dict() == {"L1": 6.0, "L2": 0.0, "L3": 0.0}
    # B가 변경 후 더 많이 늘었으므로 Bin 줄 순서가 B 먼저
    assert list(dict.fromkeys(out.loc[out["kind"] == "bin", "item"])) == ["B", "A"]


async def _yield_list(yctx: ProjectContext) -> pd.DataFrame:
    to = date.today() + timedelta(days=1)
    return await get_project(CODE).list_items(yctx, {"from": (to - timedelta(days=120)).isoformat(), "to": to.isoformat()})


async def test_yield_scenarios(yctx: ProjectContext) -> None:
    df = await _yield_list(yctx)
    assert len(df) > 0
    today = date.today()
    for r in df.itertuples():
        assert date.fromisoformat(r.yield_due) <= today + timedelta(days=1), "예정일이 지난 건만 수율 리스트에 보인다"
        grace = date.fromisoformat(r.yield_due) + timedelta(days=7)
        assert r.yield_ready and (r.yield_rate is None or r.yield_rate >= 0.8 or today >= grace), r.pub_no
        n = int(r.pub_no[-5:])
        if n % 20 == 13:
            assert r.auto_result == "데이터 부족", r.pub_no
        elif n % 8 == 1:  # 변경 장비 Wafer 수율 -5%p, BIN 7 증가
            assert r.auto_result == "Fail" and {"수율", "BIN 7"} <= set(r.auto_fail_params.split(", ")), r.pub_no
        else:  # 바뀐 것 없음 또는 수율이 좋아짐 → Fail이면 안 된다
            assert r.auto_result == "Pass", (r.pub_no, r.auto_fail_params)


async def test_yield_list_and_popup_agree(yctx: ProjectContext) -> None:
    module = get_project(CODE)
    df = await _yield_list(yctx)
    for r in df.head(6).itertuples():
        detail = await module.item_detail(yctx, f"PUB_NO={r.pub_no}|STAGE=YIELD")
        auto = detail.auto_judgment
        assert auto is not None and auto.label == r.auto_result
        assert ", ".join(x.title for x in auto.rows if x.result == "FAIL") == r.auto_fail_params
        assert detail.target_key == f"PUB_NO={r.pub_no}|STAGE=YIELD" and detail.attrs["stage"] == "YIELD"
        assert [x.row for x in auto.rows] == list(dict.fromkeys(c.row for c in detail.charts))
        assert {c.group for c in detail.charts} <= {"수율", "불량 Bin 비율"}
        ev = module.judgment_evidence(detail)
        assert ev["stage"] == "yield"


async def test_yield_down_only(yctx: ProjectContext) -> None:
    """수율이 좋아진 변경점(끝자리 5)은 평균 이동 검사가 Pass"""
    module = get_project(CODE)
    df = await _yield_list(yctx)
    ups = [r.pub_no for r in df.itertuples() if int(r.pub_no[-5:]) % 8 == 5 and r.auto_result != "데이터 부족"]
    assert ups
    detail = await module.item_detail(yctx, f"PUB_NO={ups[0]}|STAGE=YIELD")
    assert detail.auto_judgment is not None
    row = next(x for x in detail.auto_judgment.rows if x.title == "수율")
    mean = next(c for c in row.checks if c.name == "mean")
    assert mean.result == "PASS" and "감소만" in (mean.threshold or "")


async def test_main_list_has_yield_due(yctx: ProjectContext) -> None:
    main = ProjectContext(project=get_project(CODE).project, connectors=get_connectors())
    to = date.today() + timedelta(days=1)
    df = await get_project(CODE).list_items(main, {"from": (to - timedelta(days=30)).isoformat(), "to": to.isoformat()})
    assert df["yield_due"].notna().all()


async def test_slow_collection_waits_in_main_list(yctx: ProjectContext) -> None:
    """수집이 늦는 변경점(끝자리 7)은 예정일 직후 수율 리스트에 없고, Inline 리스트에 '수집 중'으로 보인다."""
    module = get_project(CODE)
    main = ProjectContext(project=module.project, connectors=get_connectors())
    to = date.today() + timedelta(days=1)
    df = await module.list_items(main, {"from": (to - timedelta(days=120)).isoformat(), "to": to.isoformat()})
    waiting = df[df["yield_ready"].eq(False) & df["yield_rate"].notna()]
    assert len(waiting), "수집 중인 변경점이 가짜 데이터에 있어야 한다"
    assert (waiting["yield_rate"].astype(float) < 0.8).all()
    rows = waiting.to_dict("records")
    module.finalize_rows(rows, "main")
    assert all(r["yield_status"].startswith("수집 중 · ") for r in rows)
    ready_pubs = set((await _yield_list(yctx))["pub_no"])
    assert not ready_pubs & set(waiting["pub_no"])
    detail = await module.item_detail(yctx, f"PUB_NO={rows[0]['pub_no']}|STAGE=YIELD")
    assert detail.auto_judgment is not None and "수집률" in (detail.auto_judgment.note or "")


async def test_batch_builds_ready_summaries(yctx: ProjectContext) -> None:
    out = await get_project(CODE).service.build_yield_summary(yctx, run_id=1, params={})
    assert out["rows"] > 0
