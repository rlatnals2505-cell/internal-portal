"""변경점 자동판정: 변경 전/후 계측값으로 (계측 스텝, 파라미터)마다 Pass/Fail을 낸다.

리스트(service.list_items)와 팝업(service.item_detail)이 이 파일의 evaluate()를 함께 쓴다 → 두 화면 결과가 같다.
규칙과 초기 기준값: docs/decisions/change-point-auto-judgment.md

검사 4개 중 하나라도 FAIL이면 그 파라미터는 FAIL, 파라미터 하나라도 FAIL이면 변경점은 FAIL.
- 평균 이동: Welch t-test p < alpha 그리고 |Δ평균| / σ(변경 전) ≥ mean_effect
- 산포 변화: Brown–Forsythe p < alpha 그리고 STD(후) / STD(전) ≥ spread_ratio
- 관리한계 이탈: 변경 전 평균 ± cl_sigma·σ 밖의 변경 후 점 비율 ≥ cl_rate,
  또는 변경 후 '일 평균'이 변경 전 평균보다 1 표준오차(σ/√그날 점 수) 이상 한쪽에 run_days일 연속
  (점 단위로 세면 수백 점 중 7연속은 우연히도 거의 항상 나오고, 표준오차 여유 없이 세면 변경 전 평균의
  표본 오차만으로도 연속이 생겨서 이렇게 센다)
- Spec: 변경 후 Spec 밖 점 수 > oos_max, 또는 Cpk(후) < cpk_min 이면서 Cpk(전)보다 낮음

direction: both(양쪽) / up(늘어날 때만 문제, 예: Defect 개수) / down(줄어들 때만 문제, 예: 수율).
한쪽만 보는 항목은 평균 이동·관리한계 이탈을 그쪽으로만 센다. 산포 변화는 원래 '커질 때'만 본다.
count_data: 개수 데이터는 관리 상한을 정규분포 대신 Poisson 분포(같은 꼬리 확률)로 잡는다.
"""

import math
from dataclasses import asdict, dataclass, field, replace
from typing import Any, Literal
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from app.projects.change_point import stats

KST = ZoneInfo("Asia/Seoul")
Result = Literal["PASS", "FAIL", "NA"]
Overall = Literal["PASS", "FAIL", "NA", "PENDING"]
Direction = Literal["both", "up", "down"]
_SIDE = {"both": 0, "up": 1, "down": -1}
_DIR_NOTE = {"both": "", "up": " (증가만)", "down": " (감소만)"}
# 리스트 '자동판정' 컬럼에 보이는 이름 (필터 값도 이 이름)
OVERALL_LABEL: dict[str, str] = {"PASS": "Pass", "FAIL": "Fail", "NA": "데이터 부족", "PENDING": "수집 중"}


@dataclass(frozen=True)
class Rules:
    min_n: int = 5  # 변경 전·후 각각 이보다 적으면 판정하지 않는다 (NA)
    alpha: float = 0.05
    mean_effect: float = 0.5  # |Δ평균| / σ(변경 전)
    spread_ratio: float = 1.5  # STD(후) / STD(전)
    cl_sigma: float = 3.0
    cl_rate: float = 0.05
    run_days: int = 7
    oos_max: int = 0
    cpk_min: float = 1.33
    direction: Direction = "both"
    min_delta: float = 0.0  # 평균 이동이 이보다 작으면 통계적으로 달라도 Pass (예: 수율 0.5%p)
    count_data: bool = False  # 개수 데이터(Defect): 관리 상한을 Poisson 분포로 잡는다 (±cl_sigma와 같은 꼬리 확률)


@dataclass(frozen=True)
class Spec:
    lsl: float | None
    usl: float | None


@dataclass
class Check:
    name: str  # mean | spread | control | spec
    label: str
    result: Result
    value: str  # 화면에 보이는 값 (예: "Δ +12.3 (0.61σ), p 0.002")
    threshold: str  # 화면에 보이는 기준
    metrics: dict[str, float | int | None] = field(default_factory=dict)  # 판정 근거·테스트용 숫자


@dataclass
class ParamResult:
    result: Result
    checks: list[Check]

    @property
    def failed(self) -> list[str]:
        return [c.label for c in self.checks if c.result == "FAIL"]

    def as_dict(self) -> dict[str, Any]:
        return {"result": self.result, "checks": [asdict(c) for c in self.checks]}


def rules_for(param: str, step: str, base: Rules, overrides: dict[str, dict[str, Any]]) -> Rules:
    """파라미터별 기준값: 'step|param' > 'param' 순서로 덮어쓴다."""
    r = base
    for k in (param, f"{step}|{param}"):
        if k in overrides:
            r = replace(r, **overrides[k])
    return r


def _f(v: float | None) -> str:
    """유효숫자 약 4자리 (프론트 fmtStat과 같은 규칙)."""
    if v is None or not math.isfinite(v):
        return "-"
    a = abs(v)
    if a >= 1000:
        return f"{v:.0f}"
    if a >= 100:
        return f"{v:.1f}"
    if a >= 1:
        return f"{v:.2f}"
    return "0" if a == 0 else f"{v:.3g}"


def _p(p: float | None) -> str:
    return "-" if p is None else "<0.001" if p < 0.001 else f"{p:.3f}"


def _na(name: str, label: str, threshold: str, why: str) -> Check:
    return Check(name, label, "NA", why, threshold)


def evaluate(g: pd.DataFrame, at: pd.Timestamp, spec: Spec | None, rules: Rules) -> ParamResult:
    """g: 한 (계측 스텝, 파라미터)의 measured_at(UTC), value. at: 변경 시점."""
    g = g.loc[g["value"].notna()].sort_values("measured_at", kind="stable")
    is_after = g["measured_at"] >= at
    before = g.loc[~is_after, "value"].to_numpy(dtype=float)
    after_df = g.loc[is_after]
    after = after_df["value"].to_numpy(dtype=float)
    r = rules
    enough = len(before) >= r.min_n and len(after) >= r.min_n
    short = f"데이터 부족 (전 {len(before)} · 후 {len(after)}, {r.min_n}개 이상 필요)"
    checks: list[Check] = []

    # 평균 이동
    side = _SIDE[r.direction]
    note = _DIR_NOTE[r.direction]
    th = f"p < {r.alpha:g} 그리고 ≥ {r.mean_effect:g}σ" + (f", |Δ| ≥ {r.min_delta:g}" if r.min_delta else "") + note
    if not enough:
        checks.append(_na("mean", "평균 이동", th, short))
    else:
        w = stats.welch(before, after)
        sd_b = float(before.std(ddof=1))
        delta = float(after.mean() - before.mean())
        effect = abs(delta) / sd_b if sd_b > 0 else (math.inf if delta else 0.0)
        fail = w is not None and w.p < r.alpha and effect >= r.mean_effect and abs(delta) >= r.min_delta
        fail = fail and (side == 0 or delta * side > 0)
        checks.append(Check("mean", "평균 이동", "FAIL" if fail else "PASS",
                            f"Δ {'+' if delta >= 0 else ''}{_f(delta)} ({_f(effect)}σ), p {_p(w.p if w else None)}", th,
                            {"delta": delta, "effect": effect, "p": w.p if w else None}))

    # 산포 변화
    th = f"p < {r.alpha:g} 그리고 STD ×{r.spread_ratio:g} 이상"
    if not enough:
        checks.append(_na("spread", "산포 변화", th, short))
    else:
        bf = stats.brown_forsythe(before, after)
        sd_b, sd_a = float(before.std(ddof=1)), float(after.std(ddof=1))
        ratio = sd_a / sd_b if sd_b > 0 else (math.inf if sd_a > 0 else 1.0)
        fail = bf is not None and bf.p < r.alpha and ratio >= r.spread_ratio
        checks.append(Check("spread", "산포 변화", "FAIL" if fail else "PASS",
                            f"STD ×{_f(ratio)}, p {_p(bf.p if bf else None)}", th,
                            {"ratio": ratio, "p": bf.p if bf else None}))

    # 관리한계 이탈 (변경 전 기준)
    limit = f"Poisson 상한({r.cl_sigma:g}σ 꼬리)" if r.count_data else f"±{r.cl_sigma:g}σ"
    th = f"{limit} 밖 {r.cl_rate:.0%} 이상 또는 일 평균 {r.run_days}일 연속 한쪽{note}"
    if not enough:
        checks.append(_na("control", "관리한계 이탈", th, short))
    else:
        mu, sd = float(before.mean()), float(before.std(ddof=1))
        lo = -math.inf if side == 1 else mu - r.cl_sigma * sd
        hi = math.inf if side == -1 else mu + r.cl_sigma * sd
        if r.count_data and side != -1:
            hi = float(stats.poisson_upper_limit(mu, 0.5 * math.erfc(r.cl_sigma / math.sqrt(2))))
        rate = stats.out_of_limits_rate(after, lo, hi)
        day = after_df.groupby(after_df["measured_at"].dt.tz_convert(KST).dt.date)["value"].agg(["mean", "count"])
        se = sd / np.sqrt(day["count"].to_numpy(dtype=float))
        run = stats.longest_one_side_run(day["mean"].to_numpy(dtype=float), mu, se, only=side)
        fail = rate >= r.cl_rate or run >= r.run_days
        checks.append(Check("control", "관리한계 이탈", "FAIL" if fail else "PASS",
                            f"이탈 {rate:.1%}, 연속 {run}일", th, {"rate": rate, "run_days": run}))

    # Spec
    th = f"Spec 밖 {r.oos_max}개 초과 또는 Cpk < {r.cpk_min:g}로 하락"
    # Spec 밖 점은 몇 개만 있어도 본다. Cpk는 점이 적으면 흔들리므로 enough일 때만 본다
    if spec is None or (spec.lsl is None and spec.usl is None):
        checks.append(_na("spec", "Spec", th, "Spec 없음"))
    elif not len(after):
        checks.append(_na("spec", "Spec", th, short))
    else:
        oos = stats.out_of_spec_count(after, spec.lsl, spec.usl)
        cb, ca = (stats.cpk(before, spec.lsl, spec.usl), stats.cpk(after, spec.lsl, spec.usl)) if enough else (None, None)
        drop = ca is not None and ca < r.cpk_min and (cb is None or ca < cb)
        fail = oos > r.oos_max or drop
        checks.append(Check("spec", "Spec", "FAIL" if fail else "PASS",
                            f"Spec 밖 {oos}개, Cpk {_f(cb)} → {_f(ca)}", th,
                            {"oos": oos, "cpk_before": cb, "cpk_after": ca}))

    results = {c.result for c in checks}
    result: Result = "FAIL" if "FAIL" in results else "PASS" if "PASS" in results else "NA"
    return ParamResult(result, checks)


def overall(results: list[Result], window_closed: bool) -> Overall:
    """변경점 하나의 결과. FAIL은 수집 중이어도 FAIL (바로 볼 수 있게)."""
    if "FAIL" in results:
        return "FAIL"
    if not window_closed:
        return "PENDING"
    return "PASS" if "PASS" in results else "NA"


def series_key(step: str, param: str) -> str:
    """팝업의 줄 키 (ChartSpec.row)와 같다."""
    return f"{step}|{param}"


def spec_table(spec_df: pd.DataFrame | None) -> dict[tuple[str, str], Spec]:
    """spec.sql 결과 → {(계측 스텝, 파라미터): Spec}"""
    if spec_df is None or spec_df.empty:
        return {}

    def num(v: Any) -> float | None:
        return None if v is None or pd.isna(v) else float(v)
    return {(str(r.metro_step), str(r.item)): Spec(num(r.lsl), num(r.usl)) for r in spec_df.itertuples()}

