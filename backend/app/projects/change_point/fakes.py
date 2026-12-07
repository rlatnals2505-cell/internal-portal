"""가짜 데이터 (USE_FAKE_CONNECTORS=true일 때 사용). 실제 데이터는 저장소에 넣지 않는다.

FAKE_QUERIES의 키는 queries/*.sql 파일 이름과 같아야 한다.
까다로운 경우도 포함한다:
- 변경 후 변경 장비를 거친 Wafer만 계측값이 뛰는 변경점 (4건 중 1건, 판정 '이상 있음' 후보)
- 자동판정 확인용 (첫 계측 항목에만): 변경 후 산포만 커짐(10건 중 PUB 끝자리 5), Spec 밖 점(끝자리 7),
  데이터 부족(20건 중 끝자리 13: 점이 아주 적음). 최근 14일 안의 변경점은 '수집 중'
- Spec: 기준값 ± 5σ (PARTICLE·RESIDUE는 상한만), METAL 계측은 Spec 없음
- Defect: 6건 중 PUB 끝자리 3은 변경 후 변경 장비 Wafer만 PARTICLE 증가(Fail 후보),
  끝자리 4는 변경 후 모든 유형이 줄어듦(늘어날 때만 문제라 Pass여야 한다). Defect Spec은 없다
- 수율: 지연 일수는 미리보기에서 판정 가능한 건이 보이도록 실제보다 짧게 잡았다 (PHOTO 7 ~ IMP 28일).
  8건 중 끝자리 1은 변경 후 변경 장비 Wafer만 수율 -5%p·BIN 7 증가(Fail 후보), 끝자리 5는 수율 +1.5%p(좋아짐 → Pass).
  수율은 '통과 시각 + 지연 일수'가 지난 Wafer만 나온다 (예정일 전에는 일부만)
- 코멘트 빈 값, 계측값 빈 값
- 점이 가장 많은 변경점(PUB-00001, 성능 확인용)
"""

import zlib
from datetime import UTC, date, datetime, timedelta
from typing import Any

import numpy as np
import pandas as pd

from app.projects.change_point import schemas_source as src

N_CHANGES = 60
DAYS_BACK = 45
NORMAL_WAFERS = 300  # 계측 항목 하나에 찍히는 Wafer 수 (변경 전후 합계)
MAX_WAFERS = 1500  # PUB-00001 (성능 확인용, scattergl 전환 기준 이상)
PRODUCT = "PRD1+A0"  # 계측 스텝 이름 앞에 붙는 제품 코드 (가짜)

_COMMENTS = [
    "PM 후 Chamber 교체", "RCP 공정 시간 5% 변경", "신규 장비 투입", "가스 유량 조정", "Slurry Lot 변경",
    "Pad 교체", "온도 Setpoint 2℃ 상향", "", "Focus Offset 보정", "Chuck 교체",
]
_BASE = {"THK": 5000, "RANGE": 120, "DISH": 300, "CD": 45, "OVL_X": 0, "OVL_Y": 0, "DEPTH": 2500,
         "PROFILE": 88, "RS": 0.08, "PARTICLE": 15, "RESIDUE": 5}
_SIGMA = {"THK": 40, "RANGE": 15, "DISH": 20, "CD": 1.2, "OVL_X": 2.5, "OVL_Y": 2.5, "DEPTH": 30,
          "PROFILE": 0.8, "RS": 0.003, "PARTICLE": 4, "RESIDUE": 2}


def _now() -> datetime:
    """시각을 정시로 내려서 같은 시간대 안에서는 목록이 바뀌지 않게 한다."""
    return datetime.now(UTC).replace(minute=0, second=0, microsecond=0)


def _all_changes() -> pd.DataFrame:
    rng = np.random.default_rng(7)
    now = _now()
    rows = []
    for i in range(N_CHANGES):
        rows.append({
            "pub_no": f"PUB-{i + 1:05d}",
            "change_date": now - timedelta(hours=int(i * DAYS_BACK * 24 / N_CHANGES) + int(rng.integers(0, 6))),
            "pre_process": str(rng.choice(src.PRE_PROCESSES)),
            "affected_process": str(rng.choice(src.AFFECTED_PROCESSES)),
            "comment": _COMMENTS[i % len(_COMMENTS)] or None,
            "change_eqp": str(rng.choice(src.PRE_EQPS)),
            "change_rcp": str(rng.choice(src.PRE_RCPS)),
            "change_chamber": str(rng.choice(src.PRE_CHAMBERS)),
        })
    return pd.DataFrame(rows)


def _as_ts(v: Any) -> pd.Timestamp:
    ts = pd.Timestamp(v.isoformat() if isinstance(v, date) else v)
    return ts.tz_localize(UTC) if ts.tzinfo is None else ts


def _items(params: dict[str, Any]) -> pd.DataFrame:
    df = _all_changes()
    if params.get("from") is not None:
        df = df[df["change_date"] >= _as_ts(params["from"])]
    if params.get("to") is not None:
        df = df[df["change_date"] < _as_ts(params["to"])]
    return df.reset_index(drop=True)


def _change_info(params: dict[str, Any]) -> pd.DataFrame:
    df = _all_changes()
    return df[df["pub_no"] == str(params["pub_no"]).upper()].reset_index(drop=True)


def _item_detail(params: dict[str, Any]) -> pd.DataFrame:
    t0, t1 = _as_ts(params["from"]), _as_ts(params["to"])
    change_at = t0 + (t1 - t0) / 2  # service가 변경 시점 앞뒤로 같은 기간을 요청한다
    changes = _all_changes()
    info = changes[(changes["change_date"] - change_at).abs() < pd.Timedelta(minutes=1)]
    pub = info.iloc[0] if len(info) else None
    seed = zlib.crc32(str(pub["pub_no"] if pub is not None else change_at).encode())
    rng = np.random.default_rng(seed)
    num = int(pub["pub_no"][-5:]) if pub is not None else 0
    n = MAX_WAFERS if num == 1 else 8 if num % 20 == 13 else NORMAL_WAFERS
    shifted = num % 4 == 2  # 4건 중 1건은 변경 후 이상
    first = src.METRO_ITEMS[str(params["affected_process"])][0][0]

    span = (t1 - t0).total_seconds()
    frames = []
    for item, _unit in src.METRO_ITEMS[str(params["affected_process"])]:
        measured = t0 + pd.to_timedelta(np.sort(rng.uniform(0, span, n)), unit="s")
        pre_eqp = rng.choice(src.PRE_EQPS, n)
        value = rng.normal(_BASE[item], _SIGMA[item], n)
        after = measured >= change_at
        if shifted:
            hit = after & (pre_eqp == pub["change_eqp"])
            value = np.where(hit, value + 3 * _SIGMA[item], value)
        if item == first and num % 10 == 5:  # 평균은 그대로, 산포만 2배
            value = np.where(after, _BASE[item] + (value - _BASE[item]) * 2, value)
        if item == first and num % 10 == 7:  # 변경 후 몇 점이 Spec 위로
            idx = np.flatnonzero(after)[:3]
            value[idx] = _BASE[item] + 6 * _SIGMA[item]
        value[rng.random(n) < 0.01] = np.nan  # 측정 누락
        frames.append(pd.DataFrame({
            "lot": [f"L{int(x):05d}" for x in rng.integers(0, 99999, n)],
            "wafer": rng.integers(1, 26, n),
            "metro_step": f"{PRODUCT} {src.METRO_STEP_NAMES[str(params['affected_process'])]} {item} - WAFER",
            "item": item,
            "measured_at": measured,
            "value": value,
            "pre_eqp": pre_eqp,
            "pre_rcp": rng.choice(src.PRE_RCPS, n),
            "pre_chamber": rng.choice(src.PRE_CHAMBERS, n),
        }))
    return pd.concat(frames, ignore_index=True)


_DEFECT_MEAN = {"PARTICLE": 3.0, "SCRATCH": 0.6, "RESIDUE": 1.5, "PATTERN": 1.0, "VOID": 0.4}
DEFECT_WAFERS = 150  # Defect 검사는 표본 Wafer만


def _pub_at(t0: pd.Timestamp, t1: pd.Timestamp) -> tuple[Any, pd.Timestamp]:
    change_at = t0 + (t1 - t0) / 2  # service가 변경 시점 앞뒤로 같은 기간을 요청한다
    changes = _all_changes()
    info = changes[(changes["change_date"] - change_at).abs() < pd.Timedelta(minutes=1)]
    return (info.iloc[0] if len(info) else None), change_at


def _defect_detail(params: dict[str, Any]) -> pd.DataFrame:
    t0, t1 = _as_ts(params["from"]), _as_ts(params["to"])
    pub, change_at = _pub_at(t0, t1)
    num = int(pub["pub_no"][-5:]) if pub is not None else 0
    rng = np.random.default_rng(zlib.crc32(f"defect:{pub['pub_no'] if pub is not None else change_at}".encode()))
    n = 600 if num == 1 else 8 if num % 20 == 13 else DEFECT_WAFERS
    inspected = t0 + pd.to_timedelta(np.sort(rng.uniform(0, (t1 - t0).total_seconds(), n)), unit="s")
    pre_eqp = rng.choice(src.PRE_EQPS, n)
    after = inspected >= change_at
    wafer = pd.DataFrame({
        "lot": [f"L{int(x):05d}" for x in rng.integers(0, 99999, n)], "wafer": rng.integers(1, 26, n),
        "inspect_step": f"{PRODUCT} {params['affected_process']} DEFECT INSP", "inspected_at": inspected,
        "pre_eqp": pre_eqp, "pre_rcp": rng.choice(src.PRE_RCPS, n), "pre_chamber": rng.choice(src.PRE_CHAMBERS, n),
    })
    frames = []
    for cls, mean in _DEFECT_MEAN.items():
        lam = np.full(n, mean)
        if num % 6 == 3 and cls == "PARTICLE" and pub is not None:
            lam = np.where(after & (pre_eqp == pub["change_eqp"]), mean * 5, lam)
        if num % 6 == 4:
            lam = np.where(after, mean * 0.4, lam)
        count = rng.poisson(lam)
        keep = count > 0  # 실제 테이블처럼 0개 유형은 행이 없다 → service가 0을 채운다
        frames.append(wafer[keep].assign(defect_class=cls, count=count[keep]))
    return pd.concat(frames, ignore_index=True).sort_values("inspected_at", ignore_index=True)


def _defect_auto_data(params: dict[str, Any]) -> pd.DataFrame:
    window = timedelta(days=int(params["window_days"]))
    frames = []
    for c in _items(params).itertuples():
        at = _as_ts(c.change_date)
        d = _defect_detail({"pre_process": c.pre_process, "affected_process": c.affected_process,
                            "from": (at - window).to_pydatetime(), "to": (at + window).to_pydatetime()})
        frames.append(d.assign(pub_no=c.pub_no))
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


YIELD_LAG_DAYS = {"PHOTO": 7, "CMP": 10, "ETCH": 14, "CVD": 21, "IMP": 28}
YIELD_WAFERS = 200
TOTAL_DIE = 500
_BIN_SHARE = {"BIN 3": 0.30, "BIN 5": 0.25, "BIN 7": 0.20, "BIN 9": 0.12, "BIN 12": 0.08, "BIN 15": 0.05}


def _yield_lag(_params: dict[str, Any]) -> pd.DataFrame:
    return pd.DataFrame([{"process": k, "lag_days": v} for k, v in YIELD_LAG_DAYS.items()])


def _yield_summary(params: dict[str, Any]) -> pd.DataFrame:
    t0, t1 = _as_ts(params["from"]), _as_ts(params["to"])
    pub, change_at = _pub_at(t0, t1)
    num = int(pub["pub_no"][-5:]) if pub is not None else 0
    rng = np.random.default_rng(zlib.crc32(f"yield:{pub['pub_no'] if pub is not None else change_at}".encode()))
    n = 8 if num % 20 == 13 else YIELD_WAFERS
    passed = t0 + pd.to_timedelta(np.sort(rng.uniform(0, (t1 - t0).total_seconds(), n)), unit="s")
    pre_eqp = rng.choice(src.PRE_EQPS, n)
    after = passed >= change_at
    y = rng.normal(92.0, 1.5, n)
    extra_bin7 = np.zeros(n)
    if num % 8 == 1 and pub is not None:
        hit = after & (pre_eqp == pub["change_eqp"])
        y = np.where(hit, y - 5.0, y)
        extra_bin7 = np.where(hit, 5.0, 0.0)
    if num % 8 == 5:
        y = np.where(after, y + 1.5, y)
    good = np.clip(np.round(np.clip(y, 50, 99.5) / 100 * TOTAL_DIE), 0, TOTAL_DIE).astype(int)
    # Probe까지 걸리는 일수: 공정별 지연 + Wafer마다 0~3일. num % 8 == 7은 절반이 10일 더 늦다(수집률이 늦게 오르는 경우)
    late = np.random.default_rng(zlib.crc32(f"yield-late:{num}".encode()))
    extra = late.integers(0, 4, n) + np.where((num % 8 == 7) & (late.random(n) < 0.5), 10, 0)
    probed = passed + pd.Timedelta(days=YIELD_LAG_DAYS[str(params["pre_process"])]) + pd.to_timedelta(extra, unit="D")
    now = pd.Timestamp(_now())
    keep = np.asarray(probed <= now)  # 수율이 나온 Wafer
    rows = []
    for i in np.flatnonzero(~keep & np.asarray(passed <= now)):  # 통과했지만 수율이 아직 없는 Wafer (LEFT JOIN)
        rows.append({"lot": f"L{int(late.integers(0, 99999)):05d}", "wafer": int(late.integers(1, 26)),
                     "passed_at": passed[i], "pre_eqp": pre_eqp[i], "pre_rcp": str(late.choice(src.PRE_RCPS)),
                     "pre_chamber": str(late.choice(src.PRE_CHAMBERS)), "total_die": None, "good_die": None,
                     "bin": None, "bin_count": None})
    for i in np.flatnonzero(keep):
        wafer = {"lot": f"L{int(rng.integers(0, 99999)):05d}", "wafer": int(rng.integers(1, 26)), "passed_at": passed[i],
                 "pre_eqp": pre_eqp[i], "pre_rcp": str(rng.choice(src.PRE_RCPS)),
                 "pre_chamber": str(rng.choice(src.PRE_CHAMBERS)), "total_die": TOTAL_DIE, "good_die": int(good[i])}
        fail = TOTAL_DIE - int(good[i])
        b7 = min(fail, int(round(extra_bin7[i] / 100 * TOTAL_DIE)))
        counts = rng.multinomial(fail - b7, list(_BIN_SHARE.values()))
        counts[list(_BIN_SHARE).index("BIN 7")] += b7
        bins = [(b, int(c)) for b, c in zip(_BIN_SHARE, counts, strict=True) if c > 0]
        rows += [{**wafer, "bin": b, "bin_count": c} for b, c in bins] or [{**wafer, "bin": None, "bin_count": 0}]
    return pd.DataFrame(rows, columns=[c.name for c in src.YIELD])


def _spec(_params: dict[str, Any]) -> pd.DataFrame:
    rows = []
    for proc, items in src.METRO_ITEMS.items():
        if proc == "METAL":  # Spec 없는 계측 (Spec 검사는 '데이터 부족'이 아니라 'Spec 없음')
            continue
        for item, _unit in items:
            one_sided = item in ("PARTICLE", "RESIDUE")
            rows.append({"metro_step": f"{PRODUCT} {src.METRO_STEP_NAMES[proc]} {item} - WAFER", "item": item,
                         "lsl": None if one_sided else _BASE[item] - 5 * _SIGMA[item],
                         "usl": _BASE[item] + 5 * _SIGMA[item], "target": _BASE[item]})
    return pd.DataFrame(rows)


def _auto_judge_data(params: dict[str, Any]) -> pd.DataFrame:
    """기간 안 변경점마다 팝업과 같은 계측값(_item_detail)을 만들어 붙인다 → 리스트와 팝업의 자동판정이 같다."""
    window = timedelta(days=int(params["window_days"]))
    frames = []
    for c in _items(params).itertuples():
        at = _as_ts(c.change_date)
        d = _item_detail({"pre_process": c.pre_process, "affected_process": c.affected_process,
                          "from": (at - window).to_pydatetime(), "to": (at + window).to_pydatetime()})
        frames.append(d.assign(pub_no=c.pub_no))
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


# UI 미리보기(scripts/export_mock.py): 영향공정·자동판정이 같은 변경점끼리 상세 표본을 돌려 쓴다
MOCK_SAMPLE_MATCH = ["affected_process", "auto_result"]  # 영향공정(그래프 모양)이 먼저, 그다음 자동판정 결과
MOCK_DETAIL_SAMPLES = 20  # 영향공정 × 자동판정 조합마다 표본 하나

FAKE_QUERIES = {
    "items": _items,
    "change_info": _change_info,
    "item_detail": _item_detail,
    "spec": _spec,
    "auto_judge_data": _auto_judge_data,
    "defect_detail": _defect_detail,
    "defect_auto_data": _defect_auto_data,
    "yield_lag": _yield_lag,
    "yield_summary": _yield_summary,
}

# 수율 단계 미리보기 표본: 수율 자동판정 결과가 같은 표본을 돌려 쓴다 (팝업 줄은 수율 + Bin으로 모양이 같다)
MOCK_SAMPLE_MATCH_STAGES = {"yield": ["auto_result"]}
MOCK_STAGE_DETAIL_SAMPLES = 6
