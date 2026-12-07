"""변경점 자동판정: 통계 계산, 검사 경계값, 가짜 데이터 경우별 결과, 리스트–팝업 일치, 판정 근거."""

import json
import math
from datetime import UTC, date, datetime, timedelta

import numpy as np
import pandas as pd
import pytest

from app.connectors import get_connectors
from app.core.project import ProjectContext, get_project
from app.projects.change_point import autojudge as aj
from app.projects.change_point import stats

CODE = "change_point"
AT = pd.Timestamp("2026-11-01T00:00:00Z")


@pytest.fixture
def ctx() -> ProjectContext:
    return ProjectContext(project=get_project(CODE).project, connectors=get_connectors())


# ---------------------------------------------------------------- 통계 계산
def test_t_distribution_closed_forms() -> None:
    assert stats.t_two_sided_p(1.5, 1) == pytest.approx(1 - 2 * math.atan(1.5) / math.pi, abs=1e-10)  # 코시
    assert stats.t_two_sided_p(2, 2) == pytest.approx(1 - 2 / math.sqrt(6), abs=1e-10)
    assert stats.t_two_sided_p(2.228139, 10) == pytest.approx(0.05, abs=1e-5)  # t 분포표
    assert stats.t_two_sided_p(0, 5) == pytest.approx(1)


def test_f_distribution_matches_t_squared_and_table() -> None:
    for t, df in [(1.3, 4), (2.5, 17), (0.4, 120)]:
        assert stats.f_sf(t * t, 1, df) == pytest.approx(stats.t_two_sided_p(t, df), rel=1e-9)
    assert stats.f_sf(4.9646, 1, 10) == pytest.approx(0.05, abs=1e-4)  # F(1,10) 5% 임계값
    assert stats.f_sf(3.3258, 5, 10) == pytest.approx(0.05, abs=1e-4)  # F(5,10) 5% 임계값


def test_welch_matches_frontend_example() -> None:
    r = stats.welch(np.array([2, 4, 4, 4, 5, 5, 7, 9.0]), np.array([6, 7, 8, 9, 10, 11, 12, 15, 9.0]))
    assert r is not None
    assert r.stat == pytest.approx(3.937363, abs=1e-5)
    assert r.df == pytest.approx(14.786923, abs=1e-5)
    assert 0.001 < r.p < 0.002
    assert stats.welch(np.array([1.0]), np.array([1.0, 2.0])) is None
    assert stats.welch(np.array([2.0, 2.0]), np.array([2.0, 2.0])) is None


def test_brown_forsythe_equals_pooled_t_on_median_deviations() -> None:
    rng = np.random.default_rng(3)
    a, b = rng.normal(0, 1, 40), rng.normal(0, 2, 30)
    r = stats.brown_forsythe(a, b)
    za, zb = np.abs(a - np.median(a)), np.abs(b - np.median(b))
    sp2 = (((za - za.mean()) ** 2).sum() + ((zb - zb.mean()) ** 2).sum()) / (len(za) + len(zb) - 2)
    t = (zb.mean() - za.mean()) / math.sqrt(sp2 * (1 / len(za) + 1 / len(zb)))
    assert r is not None
    assert r.stat == pytest.approx(t * t, rel=1e-9)
    assert r.p == pytest.approx(stats.t_two_sided_p(t, len(za) + len(zb) - 2), rel=1e-9)
    assert r.p < 0.05


def test_run_spec_and_cpk() -> None:
    assert stats.longest_one_side_run(np.array([1, 2, 3, -1, 4, 5, 6, 7, 0, 8.0]), 0) == 4
    margins = np.array([0.5, 0.5, 2.0, 0.5])
    assert stats.longest_one_side_run(np.array([1, 1, 1, 1.0]), 0, margins) == 2  # 셋째 점은 여유 안이라 끊김
    assert stats.out_of_spec_count(np.array([1, 5, 9.0]), 2, 8) == 2
    assert stats.out_of_spec_count(np.array([1, 5, 9.0]), None, 8) == 1
    v = np.array([9.0, 10, 11])  # 평균 10, σ 1
    assert stats.cpk(v, 4, 13) == pytest.approx(1.0)
    assert stats.cpk(v, None, 16) == pytest.approx(2.0)
    assert stats.cpk(v, None, None) is None


# ---------------------------------------------------------------- 검사 경계값
def _frame(before: np.ndarray, after: np.ndarray, days: int = 14) -> pd.DataFrame:
    tb = AT - pd.to_timedelta(np.linspace(days * 86400, 60, len(before)), unit="s")
    ta = AT + pd.to_timedelta(np.linspace(0, days * 86400 - 60, len(after)), unit="s")
    return pd.DataFrame({"measured_at": [*tb, *ta], "value": [*before, *after]})


def _check(r: aj.ParamResult, name: str) -> aj.Check:
    return next(c for c in r.checks if c.name == name)


def _std(n: int, seed: int) -> np.ndarray:
    """평균 0, 표본 표준편차 1로 맞춘 값 (기준값 경계를 정확히 시험하려고)"""
    x = np.random.default_rng(seed).normal(0, 1, n)
    return (x - x.mean()) / x.std(ddof=1)


def test_mean_shift_needs_both_p_and_effect() -> None:
    before, base = _std(300, 1), _std(300, 2)
    rules = aj.Rules()
    big = aj.evaluate(_frame(before, base + 0.6), AT, None, rules)  # 0.6σ, p 아주 작음
    small = aj.evaluate(_frame(before, base + 0.4), AT, None, rules)  # p는 작지만 0.4σ < 0.5σ
    assert _check(big, "mean").result == "FAIL"
    assert _check(small, "mean").result == "PASS"
    assert _check(small, "mean").metrics["p"] < 0.05


def test_spread_needs_both_p_and_ratio() -> None:
    before, base = _std(300, 1), _std(300, 2)
    assert _check(aj.evaluate(_frame(before, base * 1.6), AT, None, aj.Rules()), "spread").result == "FAIL"
    assert _check(aj.evaluate(_frame(before, base * 1.4), AT, None, aj.Rules()), "spread").result == "PASS"


def test_control_limit_rate_and_daily_run() -> None:
    before = _std(300, 1)
    after = _std(300, 2) * 0.2
    after[:20] = 5.0  # 20/300 = 6.7% > 5%
    r = aj.evaluate(_frame(before, after), AT, None, aj.Rules())
    assert _check(r, "control").result == "FAIL" and _check(r, "control").metrics["rate"] > 0.05
    # 변경 후 매일 평균이 변경 전 평균보다 확실히 높음 → 14일 연속 (점 비율은 0)
    shifted = aj.evaluate(_frame(before, _std(300, 2) * 0.2 + 0.5), AT, None, aj.Rules())
    assert _check(shifted, "control").metrics["run_days"] >= 7 and _check(shifted, "control").result == "FAIL"


def test_spec_out_of_spec_and_cpk_drop() -> None:
    before, after = _std(300, 1), _std(300, 2)
    ok = aj.evaluate(_frame(before, after), AT, aj.Spec(-6, 6), aj.Rules())
    assert _check(ok, "spec").result == "PASS"  # Cpk 약 2
    out = after.copy()
    out[5] = 7.0
    assert _check(aj.evaluate(_frame(before, out), AT, aj.Spec(-6, 6), aj.Rules()), "spec").result == "FAIL"
    wide = aj.evaluate(_frame(before, after * 1.6), AT, aj.Spec(-6, 6), aj.Rules())  # Cpk 2 → 1.25
    assert _check(wide, "spec").result == "FAIL"
    assert _check(aj.evaluate(_frame(before, after), AT, None, aj.Rules()), "spec").result == "NA"  # Spec 없음


def test_too_few_points_is_na_and_overall_rules() -> None:
    r = aj.evaluate(_frame(_std(4, 1), _std(30, 2)), AT, aj.Spec(-6, 6), aj.Rules())
    assert {c.name: c.result for c in r.checks} == {"mean": "NA", "spread": "NA", "control": "NA", "spec": "PASS"}
    assert r.result == "PASS"
    assert aj.evaluate(_frame(_std(4, 1), _std(4, 2)), AT, None, aj.Rules()).result == "NA"
    assert aj.overall(["PASS", "FAIL"], window_closed=False) == "FAIL"  # 수집 중이어도 Fail은 바로
    assert aj.overall(["PASS", "PASS"], window_closed=False) == "PENDING"
    assert aj.overall(["PASS", "NA"], window_closed=True) == "PASS"
    assert aj.overall(["NA"], window_closed=True) == "NA"


def test_rules_override_order() -> None:
    over = {"CD": {"mean_effect": 1.0}, "STEP A|CD": {"mean_effect": 2.0}}
    assert aj.rules_for("CD", "STEP B", aj.Rules(), over).mean_effect == 1.0
    assert aj.rules_for("CD", "STEP A", aj.Rules(), over).mean_effect == 2.0
    assert aj.rules_for("THK", "STEP A", aj.Rules(), over).mean_effect == 0.5


# ---------------------------------------------------------------- 가짜 데이터 경우별, 리스트–팝업 일치
async def _list60(ctx: ProjectContext) -> pd.DataFrame:
    to = date.today() + timedelta(days=1)
    return await get_project(CODE).list_items(ctx, {"from": (to - timedelta(days=60)).isoformat(), "to": to.isoformat()})


async def test_fake_scenarios_hit_expected_checks(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    df = await _list60(ctx)
    assert set(df["auto_result"]) <= set(aj.OVERALL_LABEL.values())
    for row in df.itertuples():
        n = int(row.pub_no[-5:])
        closed = datetime.now(UTC) >= pd.Timestamp(row.change_date) + timedelta(days=14)
        if n % 4 == 2:  # 변경 장비 Wafer만 +3σ
            assert row.auto_result == "Fail", row.pub_no
        elif n % 20 == 13 and closed:
            assert row.auto_result == "데이터 부족", row.pub_no
        elif n % 10 in (5, 7):  # 산포 2배 / Spec 밖 3점 (METAL은 Spec 없음)
            detail = await module.item_detail(ctx, f"PUB_NO={row.pub_no}")
            first = detail.auto_judgment.model_dump()["rows"][0]
            name = "spread" if n % 10 == 5 else "spec"
            if name == "spec" and detail.fields["affected_process"] == "METAL":
                assert next(c for c in first["checks"] if c["name"] == "spec")["result"] == "NA"
                continue
            assert next(c for c in first["checks"] if c["name"] == name)["result"] == "FAIL", row.pub_no
        elif n % 6 == 3 and n % 20 != 13:  # 변경 장비 Wafer만 PARTICLE Defect 증가
            assert row.auto_result == "Fail" and "Defect PARTICLE" in row.auto_fail_params, row.pub_no
        elif n % 20 != 13:  # 바뀐 것 없음(Defect 감소 포함) → Fail이면 안 된다
            assert row.auto_result in ("Pass", "수집 중"), (row.pub_no, row.auto_fail_params)
        defect_fails = [p for p in row.auto_fail_params.split(", ") if p.startswith("Defect")]
        assert set(defect_fails) <= {"Defect 합계", "Defect PARTICLE"}, (row.pub_no, defect_fails)  # 드문 유형 오탐 없음
        if n % 6 != 3:
            assert not defect_fails, row.pub_no


async def test_list_and_popup_agree(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    df = await _list60(ctx)
    for row in df.head(12).itertuples():
        auto = (await module.item_detail(ctx, f"PUB_NO={row.pub_no}")).auto_judgment.model_dump()
        assert auto["label"] == row.auto_result
        assert ", ".join(r["title"] for r in auto["rows"] if r["result"] == "FAIL") == row.auto_fail_params
        assert auto["fail_count"] == sum(r["result"] == "FAIL" for r in auto["rows"])


async def test_popup_rows_match_chart_rows_and_evidence(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    detail = await module.item_detail(ctx, "PUB_NO=PUB-00002")
    auto = detail.auto_judgment.model_dump()
    assert [r["row"] for r in auto["rows"]] == list(dict.fromkeys(c.row for c in detail.charts))
    assert {c["name"] for c in auto["rows"][0]["checks"]} == {"mean", "spread", "control", "spec"}
    ev = module.judgment_evidence(detail)
    assert ev["auto_judgment"]["result"] == "FAIL"
    assert set(ev["auto_judgment"]["fail"]) == {r["row"] for r in auto["rows"] if r["result"] == "FAIL"}
    json.dumps(ev, allow_nan=False)  # 판정 근거(JSONB)에 inf·NaN이 없어야 한다


# ---------------------------------------------------------------- 한쪽 방향(Defect·수율), 개수 데이터
def test_direction_up_ignores_decrease() -> None:
    before, base = _std(300, 1), _std(300, 2)
    up = aj.Rules(direction="up")
    assert _check(aj.evaluate(_frame(before, base + 0.6), AT, None, up), "mean").result == "FAIL"
    down = aj.evaluate(_frame(before, base - 0.6), AT, None, up)  # 줄어듦 → 문제 아님
    assert _check(down, "mean").result == "PASS" and _check(down, "control").result == "PASS"
    assert _check(aj.evaluate(_frame(before, base - 0.6), AT, None, aj.Rules(direction="down")), "mean").result == "FAIL"


def test_one_side_run_only() -> None:
    v = np.array([1, 1, 1, -1, -1, -1, -1.0])
    assert stats.longest_one_side_run(v, 0) == 4
    assert stats.longest_one_side_run(v, 0, only=1) == 3
    assert stats.longest_one_side_run(v, 0, only=-1) == 4


def test_poisson_upper_limit() -> None:
    assert stats.poisson_upper_limit(0.6, 0.00135) == 4  # P(X>3)=0.0034 > tail, P(X>4)=0.0004
    assert stats.poisson_upper_limit(0, 0.00135) == 0
    lim = stats.poisson_upper_limit(50, 0.00135)  # 평균이 크면 정규 근사 50 + 3√50 ≈ 71 근처
    assert 68 <= lim <= 74


def test_rare_defect_counts_do_not_fail_control() -> None:
    rng = np.random.default_rng(5)
    before, after = rng.poisson(0.6, 300).astype(float), rng.poisson(0.6, 300).astype(float)
    r = aj.evaluate(_frame(before, after), AT, None, aj.Rules(direction="up", count_data=True))
    assert _check(r, "control").result == "PASS"


def test_defect_long_fills_zero_and_groups_rest() -> None:
    from app.projects.change_point import service

    t = pd.Timestamp("2026-11-01T00:00:00Z")
    base = {"inspect_step": "S", "inspected_at": t, "pre_eqp": "EQ01", "pre_rcp": "RCP1", "pre_chamber": "CH-A"}
    raw = pd.DataFrame([
        {**base, "lot": "L1", "wafer": 1, "defect_class": "A", "count": 4},
        {**base, "lot": "L2", "wafer": 1, "defect_class": "B", "count": 2},  # L2에는 A 행이 없음 → A 0개
    ])
    out = service._defect_long(raw)
    a = out[out["item"] == "Defect A"].set_index("lot")["value"]
    assert a["L2"] == 0 and a["L1"] == 4
    assert out[out["item"] == service.DEFECT_TOTAL].set_index("lot")["value"].to_dict() == {"L1": 4, "L2": 2}
    assert set(out["kind"]) == {"defect"}


async def test_popup_has_response_and_defect_groups(ctx: ProjectContext) -> None:
    detail = await get_project(CODE).item_detail(ctx, "PUB_NO=PUB-00003")
    groups = list(dict.fromkeys(c.group for c in detail.charts))
    assert groups[0].startswith("Response") and groups[1] == "Defect"
    rows = {r.title: r for r in detail.auto_judgment.rows}
    assert rows["Defect PARTICLE"].result == "FAIL"
    assert "증가만" in next(c.threshold for c in rows["Defect PARTICLE"].checks if c.name == "mean")
