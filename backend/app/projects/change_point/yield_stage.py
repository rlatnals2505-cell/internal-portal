"""변경점 수율 판정 단계(stage "yield")의 순수 함수: 데이터 모양 바꾸기, 수율 예정일, 최종 상태 합치기.

- 수율은 사전공정별로 1주~2달 뒤에 나오고 원본이 매우 커서, Inline(Response·Defect)과 따로 판정한다.
- 수율 요약(Wafer × 불량 Bin)은 StarRocks에서 줄여 오고(yield_summary.sql), 배치가 미리 만들어 캐시에 둔다.
- 최종 상태는 사람이 내린 Inline·수율 판정을 자동으로 합친다 (final_status 표).
자세한 결정: docs/decisions/change-point-yield-stage.md
"""

from datetime import date, timedelta
from typing import Any

import pandas as pd

from app.core.project import DEFAULT_STAGE

YIELD_STAGE = "yield"
YIELD_STEP = "PROBE"  # 팝업 줄 부제목 (수율)
BIN_STEP = "PROBE BIN"  # 팝업 줄 부제목 (불량 Bin 비율)
YIELD_ITEM = "수율"
LEGEND = ["pre_eqp", "pre_rcp", "pre_chamber"]
LONG = ["lot", "wafer", "metro_step", "item", "measured_at", "value", *LEGEND, "kind"]

# 최종 상태 이름 (리스트 '최종' 컬럼과 필터 값)
FINAL_NG, FINAL_HOLD, FINAL_OK = "이상 있음", "재확인", "이상 없음"
WAIT_FIRST, WAIT_YIELD = "Inline 대기", "수율 대기"


def due_date(change_date: Any, lag_days: int | None, window_days: int) -> date | None:
    """수율 예정일 = 변경 날짜 + 변경 후 비교 기간 + 사전공정별 지연 일수 (지연 일수를 모르면 None)"""
    if lag_days is None or change_date is None or pd.isna(change_date):
        return None
    return (pd.Timestamp(change_date).date() + timedelta(days=window_days + int(lag_days)))


def is_due(due: date | None, today: date) -> bool:
    """예정일이 지났나 (수집률을 볼 대상인가)"""
    return due is not None and today >= due


def collection_rate(summary: pd.DataFrame | None, at: pd.Timestamp, window_days: int) -> float | None:
    """변경 후 비교 기간에 사전공정을 통과한 Wafer 중 수율이 나온 Wafer 비율 (0~1).
    yield_summary.sql은 수율이 아직 없는 Wafer도 total_die NULL 행으로 준다. 통과 Wafer가 없으면 None."""
    if summary is None or summary.empty:
        return None
    w = summary.drop_duplicates(["lot", "wafer"])
    passed = pd.to_datetime(w["passed_at"], utc=True)
    after = w[(passed >= at) & (passed < at + timedelta(days=window_days))]
    if after.empty:
        return None
    return float((pd.to_numeric(after["total_die"], errors="coerce").fillna(0) > 0).mean())


def is_ready(due: date | None, today: date, rate: float | None, min_rate: float, grace_days: int) -> bool:
    """수율 판정 가능: 예정일이 지났고, 변경 후 Wafer 수집률이 min_rate 이상이거나 예정일 + grace_days일이 지났다."""
    if not is_due(due, today):
        return False
    assert due is not None
    return (rate is not None and rate >= min_rate) or today >= due + timedelta(days=grace_days)


def _str_columns(df: pd.DataFrame, cols: list[str]) -> None:
    for c in cols:
        if c in df and isinstance(df[c].dtype, pd.CategoricalDtype):
            df[c] = df[c].astype(str)


def yield_long(summary: pd.DataFrame | None, at: pd.Timestamp, top: int) -> pd.DataFrame:
    """수율 요약(Wafer × 불량 Bin 행) → 팝업·자동판정 줄.

    줄 = 수율 %(Wafer별 good/total) + 불량 Bin 비율 %(전체 불량이 많은 Bin top개).
    Bin 줄 순서는 변경 후에 많이 늘어난 순서 (리스트와 팝업이 같은 함수를 써서 순서도 같다).
    x(measured_at)는 사전공정 통과 시각이다.
    """
    if summary is None or summary.empty:
        return pd.DataFrame(columns=LONG)
    s = summary.copy()
    s["passed_at"] = pd.to_datetime(s["passed_at"], utc=True)
    _str_columns(s, [*LEGEND, "bin", "lot"])
    wafers = s.drop_duplicates(["lot", "wafer"])[["lot", "wafer", "passed_at", *LEGEND, "total_die", "good_die"]]
    wafers = wafers[pd.to_numeric(wafers["total_die"], errors="coerce").fillna(0) > 0].reset_index(drop=True)
    base = wafers[["lot", "wafer", "passed_at", *LEGEND]].rename(columns={"passed_at": "measured_at"})
    frames = [base.assign(metro_step=YIELD_STEP, item=YIELD_ITEM, kind="yield",
                          value=wafers["good_die"].to_numpy(float) / wafers["total_die"].to_numpy(float) * 100)]

    bins = s.dropna(subset=["bin"])
    bins = bins[bins["bin"] != "nan"]
    if len(bins):
        wide = bins.pivot_table(index=["lot", "wafer"], columns="bin", values="bin_count", aggfunc="sum", fill_value=0)
        wide = wide.reindex(pd.MultiIndex.from_frame(wafers[["lot", "wafer"]]), fill_value=0)
        total = wafers["total_die"].to_numpy(float)
        chosen = [str(b) for b in wide.sum().sort_values(ascending=False, kind="stable").index[:top]]
        after = (wafers["passed_at"] >= at).to_numpy()
        ratio = {b: wide[b].to_numpy(float) / total * 100 for b in chosen}

        def increase(b: str) -> float:
            v = ratio[b]
            return float(v[after].mean() - v[~after].mean()) if after.any() and (~after).any() else 0.0
        for b in sorted(chosen, key=increase, reverse=True):
            frames.append(base.assign(metro_step=BIN_STEP, item=b, kind="bin", value=ratio[b]))
    return pd.concat(frames, ignore_index=True)[LONG]


def final_status(first: str | None, yld: str | None) -> str:
    """사람이 내린 Inline·수율 판정 코드(OK / NG / HOLD / None) → 최종 상태.

    | Inline | 수율 | 최종 |
    | NG | 무엇이든 | 이상 있음 (수율 판정은 계속) |
    | 무엇이든 | NG | 이상 있음 |
    | HOLD | 무엇이든 | 재확인 |  (수율 HOLD도 재확인)
    | 미판정 | - | Inline 대기 |
    | OK | 미판정 | 수율 대기 |
    | OK | OK | 이상 없음 |
    """
    if "NG" in (first, yld):
        return FINAL_NG
    if "HOLD" in (first, yld):
        return FINAL_HOLD
    if first is None:
        return WAIT_FIRST
    if yld is None:
        return WAIT_YIELD
    return FINAL_OK


def yield_status(yld: str | None, due: date | None, today: date, labels: dict[str, str],
                 ready: bool | None = None, rate: float | None = None) -> str:
    """Inline 리스트의 '수율' 컬럼: 수율 판정 결과 / 판정 가능 / 수집 중(수집률) / 대기(예정일, D-n).
    ready는 service가 수집률 조건까지 본 값이다 (None이면 예정일만 본다)."""
    if yld is not None:
        return labels.get(yld, yld)
    if due is None:
        return "예정일 없음"
    if today < due:
        return f"대기 · {due:%m-%d} (D-{(due - today).days})"
    if ready is False:
        return f"수집 중 · {rate:.0%}" if rate is not None else "수집 중"
    return "판정 가능"


def _code(state: dict[str, Any] | None) -> str | None:
    return state.get("result_code") if state else None


def finalize_rows(rows: list[dict[str, Any]], stage: str, labels: dict[str, str], today: date) -> None:
    """core가 붙인 stage_judgments(단계별 판정)로 최종 상태와 상대 단계 상태 컬럼을 채운다."""
    for r in rows:
        sj = r.get("stage_judgments") or {}
        first, yld = _code(sj.get(DEFAULT_STAGE)), _code(sj.get(YIELD_STAGE))
        r["final_status"] = final_status(first, yld)
        if stage == YIELD_STAGE:
            r["first_status"] = labels.get(first, first) if first else "미판정"
        else:
            due = date.fromisoformat(str(r["yield_due"])[:10]) if r.get("yield_due") else None
            r["yield_status"] = yield_status(yld, due, today, labels, r.get("yield_ready"), r.get("yield_rate"))
