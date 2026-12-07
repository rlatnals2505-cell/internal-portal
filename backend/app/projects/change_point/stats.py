"""자동판정에 쓰는 통계 계산. 폐쇄망이라 scipy 없이 필요한 것만 구현한다.

- Welch t-test (양측): 평균 이동
- Brown–Forsythe 등분산 검정 (중앙값 기준 Levene): 산포 변화
- 관리한계 이탈 비율, 같은 쪽 최장 연속: 관리한계 이탈
- Spec 밖 점 수, Cpk: Spec

p 값은 정규화 불완전 베타 함수로 구한다 (프론트 lib/stats.ts의 tTwoSidedP와 같은 식).
입력은 NaN을 뺀 1차원 numpy 배열이다.
"""

import math
from dataclasses import dataclass

import numpy as np


def _betacf(x: float, a: float, b: float) -> float:
    tiny = 1e-300
    c, d = 1.0, 1.0 - (a + b) * x / (a + 1.0)
    d = 1.0 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 301):
        m2 = 2 * m
        for aa in (m * (b - m) * x / ((a + m2 - 1) * (a + m2)),
                   -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1))):
            d = 1.0 + aa * d
            d = 1.0 / (d if abs(d) > tiny else tiny)
            c = 1.0 + aa / c
            c = c if abs(c) > tiny else tiny
            h *= d * c
        if abs(d * c - 1.0) < 1e-12:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """정규화 불완전 베타 함수 I_x(a, b)."""
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x))
    if x < (a + 1) / (a + b + 2):
        return front * _betacf(x, a, b) / a
    return 1.0 - front * _betacf(1 - x, b, a) / b


def t_two_sided_p(t: float, df: float) -> float:
    if not math.isfinite(t):
        return 0.0
    return min(1.0, max(0.0, betainc(df / 2, 0.5, df / (df + t * t))))


def f_sf(f: float, d1: float, d2: float) -> float:
    """F 분포 상측 확률 P(F > f)."""
    if not math.isfinite(f):
        return 0.0
    if f <= 0:
        return 1.0
    return min(1.0, max(0.0, betainc(d2 / 2, d1 / 2, d2 / (d2 + d1 * f))))


@dataclass(frozen=True)
class TestResult:
    stat: float
    df: float
    p: float


def welch(a: np.ndarray, b: np.ndarray) -> TestResult | None:
    """Welch t-test (양측). t = (b평균 - a평균) / SE. 비교할 수 없으면 None."""
    if len(a) < 2 or len(b) < 2:
        return None
    va, vb = a.var(ddof=1) / len(a), b.var(ddof=1) / len(b)
    se2 = va + vb
    if not se2 > 0:
        return None
    t = (b.mean() - a.mean()) / math.sqrt(se2)
    df = se2**2 / (va**2 / (len(a) - 1) + vb**2 / (len(b) - 1))
    return TestResult(float(t), float(df), t_two_sided_p(float(t), float(df)))


def brown_forsythe(a: np.ndarray, b: np.ndarray) -> TestResult | None:
    """Brown–Forsythe 등분산 검정: 중앙값과의 절대편차로 2군 일원 분산분석. scipy levene(center='median')과 같다."""
    if len(a) < 2 or len(b) < 2:
        return None
    za, zb = np.abs(a - np.median(a)), np.abs(b - np.median(b))
    n = len(za) + len(zb)
    grand = (za.sum() + zb.sum()) / n
    between = len(za) * (za.mean() - grand) ** 2 + len(zb) * (zb.mean() - grand) ** 2
    within = ((za - za.mean()) ** 2).sum() + ((zb - zb.mean()) ** 2).sum()
    if not within > 0:
        return None
    f = (n - 2) * between / within
    return TestResult(float(f), float(n - 2), f_sf(float(f), 1, n - 2))


def out_of_limits_rate(values: np.ndarray, lower: float, upper: float) -> float:
    return float(((values < lower) | (values > upper)).mean()) if len(values) else math.nan


def longest_one_side_run(values: np.ndarray, center: float, margins: np.ndarray | None = None,
                         only: int = 0) -> int:
    """center보다 계속 크거나 계속 작은 점이 이어진 최대 길이. values는 시간 순.
    margins가 있으면 |값 - center| ≥ margin인 점만 한쪽으로 세고, 나머지(와 같은 값)는 연속을 끊는다.
    only=1이면 위쪽 연속만, -1이면 아래쪽 연속만 센다 (예: Defect는 늘어난 쪽만 문제)."""
    best = run = 0
    prev = 0
    for i, v in enumerate(values):
        m = 0.0 if margins is None else float(margins[i])
        side = 1 if v - center >= m and v > center else -1 if center - v >= m and v < center else 0
        if only and side != only:
            side = 0
        run = run + 1 if side != 0 and side == prev else (1 if side != 0 else 0)
        prev = side
        best = max(best, run)
    return best


def poisson_upper_limit(mean: float, tail: float) -> int:
    """개수 데이터의 관리 상한: P(X > k) ≤ tail인 가장 작은 k (X ~ Poisson(mean)).
    평균이 1 안팎인 드문 Defect는 정규분포 ±3σ로 보면 2~3개만 나와도 자주 넘어서 이렇게 잡는다."""
    if mean <= 0:
        return 0
    k, pmf = 0, math.exp(-mean)
    cdf = pmf
    while 1 - cdf > tail and k < 100_000:
        k += 1
        pmf *= mean / k
        cdf += pmf
    return k


def out_of_spec_count(values: np.ndarray, lsl: float | None, usl: float | None) -> int:
    out = np.zeros(len(values), dtype=bool)
    if lsl is not None:
        out |= values < lsl
    if usl is not None:
        out |= values > usl
    return int(out.sum())


def cpk(values: np.ndarray, lsl: float | None, usl: float | None) -> float | None:
    """양쪽 Spec이면 min(상, 하), 한쪽만 있으면 그쪽 Cpu/Cpl. 계산할 수 없으면 None."""
    if len(values) < 2 or (lsl is None and usl is None):
        return None
    sd = float(values.std(ddof=1))
    if not sd > 0:
        return None
    m = float(values.mean())
    sides = [x for x in ((usl - m) / (3 * sd) if usl is not None else None,
                         (m - lsl) / (3 * sd) if lsl is not None else None) if x is not None]
    return min(sides)
