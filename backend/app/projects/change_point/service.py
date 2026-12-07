"""변경점 관리 데이터 가공.

프레임워크가 부르는 함수:
- list_items(ctx, filters) -> DataFrame : 변경점 리스트. df.attrs["data_as_of"]에 데이터 기준시각
- item_detail(ctx, key) -> ItemDetail    : Response(계측 항목별)와 Defect(합계·유형별) 시간-값 스캐터 (변경 시점 세로선 포함)
- judgment_evidence(detail) -> dict      : 판정 근거 (항목별 변경 전후 평균 + 자동판정)
- finalize_rows(rows, stage)             : 단계별 판정으로 '최종'·'수율'·'Inline 판정' 컬럼 (core가 판정을 붙인 뒤 부른다)
- build_yield_summary(ctx, ...)          : 배치. 예정일이 지난 변경점의 수율 요약을 미리 캐시에 만든다

판정 단계: 기본(Inline, Response·Defect)과 수율(ctx.stage == "yield", 키 PUB_NO=..|STAGE=YIELD). 수율은 yield_stage.py.

자동판정(autojudge.py): 리스트와 팝업이 같은 계산(_auto_judge)을 쓴다.
Defect는 _defect_long()으로 계측값과 같은 모양(줄 = 합계·유형)으로 바꿔 같은 자동판정을 쓴다(늘어날 때만 Fail).
팝업에서는 ItemDetail.auto_judgment(core 스키마)에 {result, label, note, rows: [{row, title, result, checks}]}로 담는다.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from app.core.cache import cached_frame, make_key
from app.core.config import get_settings
from app.core.errors import AppError, ErrorCode
from app.core.project import ProjectContext
from app.core.schemas import AutoJudgment, ChartSpec, ItemDetail
from app.core.source_schema import conform
from app.core.target_key import parse_target_key
from app.projects.change_point import autojudge as aj
from app.projects.change_point import config
from app.projects.change_point import schemas_source as src
from app.projects.change_point import yield_stage as ys

PROJECT = "change_point"
KST = ZoneInfo("Asia/Seoul")  # 사용자 기준 '오늘'. UTC로 계산하면 KST 00~09시에 오늘 데이터가 빠진다.
WINDOW_DAYS = 14  # 팝업: 변경 시점 앞뒤로 보여 줄 기간
PHASES = ("변경 전", "변경 후")  # 박스 플롯 x축
DEFECT_TOTAL = "Defect 합계"
_LONG = ["lot", "wafer", "metro_step", "item", "measured_at", "value", *src.LEGEND_COLUMNS, "kind"]


def _period(filters: dict[str, Any]) -> tuple[date, date]:
    today = datetime.now(KST).date()
    try:
        d_to = date.fromisoformat(filters["to"]) if filters.get("to") else today + timedelta(days=1)
        d_from = date.fromisoformat(filters["from"]) if filters.get("from") else d_to - timedelta(days=30)
    except ValueError as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, "기간 형식은 YYYY-MM-DD입니다.") from exc
    if (d_to - d_from).days > 366:
        raise AppError(ErrorCode.VALIDATION_ERROR, "조회 기간은 1년 이내로 지정해 주세요.")
    return d_from, d_to


async def list_items(ctx: ProjectContext, filters: dict[str, Any]) -> pd.DataFrame:
    d_from, d_to = _period(filters)
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/items", {"from": d_from, "to": d_to})
    df = conform(raw, src.ITEMS, "starrocks")
    df["comment"] = df["comment"].fillna("")
    lags = await _lags(ctx)
    dues = [ys.due_date(r.change_date, lags.get(str(r.pre_process)), WINDOW_DAYS) for r in df.itertuples()]
    df["yield_due"] = [d.isoformat() if d else None for d in dues]
    summaries = await _add_readiness(ctx, df, dues, all_due=ctx.stage == ys.YIELD_STAGE)
    if ctx.stage == ys.YIELD_STAGE:
        # 수율 판정 리스트: 수율이 준비된 변경점만 (그 전 건은 Inline 리스트 '수율' 컬럼에 D-n·수집 중으로 보인다)
        keep = df["yield_ready"].fillna(False).astype(bool).to_numpy()
        df = df[keep].reset_index(drop=True)
        await _add_yield_columns(ctx, df, [s for s, k in zip(summaries, keep, strict=True) if k])
    else:
        await _add_auto_columns(ctx, df, d_from, d_to)
    df.attrs["data_as_of"] = datetime.now(UTC).isoformat()
    return df


async def _lags(ctx: ProjectContext) -> dict[str, int]:
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/yield_lag", {})
    if raw.empty:
        return {}
    lag = conform(raw, src.YIELD_LAG, "starrocks")
    return {str(r.process): int(r.lag_days) for r in lag.itertuples()}


async def _yield_summary(ctx: ProjectContext, pub_no: str, pre_process: str, at: pd.Timestamp,
                         due: date | None, force: bool = False) -> pd.DataFrame:
    """변경점 1건의 수율 요약(Wafer × 불량 Bin). 원본이 매우 커서 변경점별로 캐시에 둔다(배치가 미리 만든다).
    예정일 + 30일이 지나면 더 바뀌지 않는다고 보고 오래 둔다."""
    async def fetch() -> pd.DataFrame:
        params = {"pre_process": pre_process, "from": (at - timedelta(days=WINDOW_DAYS)).to_pydatetime(),
                  "to": (at + timedelta(days=WINDOW_DAYS)).to_pydatetime()}
        raw = await ctx.connectors.starrocks.query(f"{PROJECT}/yield_summary", params)
        return conform(raw, src.YIELD, "starrocks") if not raw.empty else pd.DataFrame(columns=[c.name for c in src.YIELD])

    settled = due is not None and datetime.now(KST).date() >= due + timedelta(days=30)
    ttl = 90 * 86400 if settled else 86400
    # 가짜 커넥터(개발·테스트)는 DB 없이 메모리 캐시만 쓴다
    return await cached_frame(make_key(PROJECT, "yield", pub_no), ttl, fetch, project_code=PROJECT, force=force,
                              use_db=not get_settings().use_fake_connectors)


def _ready(due: date | None, today: date, rate: float | None) -> bool:
    return ys.is_ready(due, today, rate, config.YIELD_MIN_COLLECTION, config.YIELD_GRACE_DAYS)


async def _add_readiness(ctx: ProjectContext, df: pd.DataFrame, dues: list[date | None], all_due: bool
                         ) -> list[pd.DataFrame | None]:
    """'yield_rate'(변경 후 Wafer 수집률)·'yield_ready'(수율 판정 가능) 컬럼을 채우고, 읽은 수율 요약을 돌려준다.

    수집률은 예정일이 지난 건만 본다(요약은 배치가 캐시에 만들어 둔다). all_due가 False(Inline 리스트)면
    예정일 + YIELD_GRACE_DAYS일 안의 건만 요약을 읽는다. 그 뒤는 수집률과 관계없이 판정 가능이다.
    """
    today = datetime.now(KST).date()
    rates: list[float | None] = []
    readies: list[bool | None] = []
    summaries: list[pd.DataFrame | None] = []
    for row, due in zip(df.itertuples(), dues, strict=True):
        summary = None
        rate = None
        if ys.is_due(due, today) and (all_due or _ready(due, today, None) is False):
            at = pd.to_datetime(row.change_date, utc=True)
            summary = await _yield_summary(ctx, str(row.pub_no), str(row.pre_process), at, due)
            rate = ys.collection_rate(summary, at, WINDOW_DAYS)
        rates.append(rate)
        readies.append(_ready(due, today, rate) if due is not None else None)
        summaries.append(summary)
    df["yield_rate"] = pd.Series(rates, index=df.index, dtype="object")
    df["yield_ready"] = pd.Series(readies, index=df.index, dtype="object")
    return summaries


async def _add_yield_columns(ctx: ProjectContext, df: pd.DataFrame, summaries: list[pd.DataFrame | None]) -> None:
    """수율 리스트 '수율 자동판정'·'Fail 항목' 컬럼. 팝업과 같은 요약·같은 계산(_auto_judge)"""
    df["auto_result"] = aj.OVERALL_LABEL["NA"]
    df["auto_fail_params"] = ""
    for (i, row), summary in zip(df.iterrows(), summaries, strict=True):
        at = pd.to_datetime(row["change_date"], utc=True)
        result, rows = _auto_judge(ys.yield_long(summary, at, config.YIELD_BIN_TOP), at, {}, closed=True)
        df.at[i, "auto_result"] = aj.OVERALL_LABEL[result]
        df.at[i, "auto_fail_params"] = ", ".join(r["title"] for r in rows if r["result"] == "FAIL")


async def _specs(ctx: ProjectContext) -> dict[tuple[str, str], aj.Spec]:
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/spec", {})
    return aj.spec_table(conform(raw, src.SPEC, "starrocks") if not raw.empty else None)


async def _add_auto_columns(ctx: ProjectContext, df: pd.DataFrame, d_from: date, d_to: date) -> None:
    """리스트 '자동판정'·'Fail 파라미터' 컬럼. 기간 안 변경점의 계측값을 한 번에 가져와 변경점마다 계산한다."""
    df["auto_result"] = aj.OVERALL_LABEL["NA"]
    df["auto_fail_params"] = ""
    if df.empty:
        return
    raw = await ctx.connectors.starrocks.query(
        f"{PROJECT}/auto_judge_data", {"from": d_from, "to": d_to, "window_days": WINDOW_DAYS})
    empty = pd.DataFrame(columns=[c.name for c in src.AUTO_DATA])
    data = conform(raw, src.AUTO_DATA, "starrocks") if not raw.empty else empty
    data["measured_at"] = pd.to_datetime(data["measured_at"], utc=True)
    data["kind"] = "response"
    raw_d = await ctx.connectors.starrocks.query(
        f"{PROJECT}/defect_auto_data", {"from": d_from, "to": d_to, "window_days": WINDOW_DAYS})
    defects = conform(raw_d, src.DEFECT_AUTO, "starrocks") if not raw_d.empty else None
    specs = await _specs(ctx)
    by_pub = dict(tuple(data.groupby("pub_no", sort=False)))
    defect_by_pub = dict(tuple(defects.groupby("pub_no", sort=False))) if defects is not None else {}
    for i, row in df.iterrows():
        at = pd.to_datetime(row["change_date"], utc=True)
        resp = by_pub.get(row["pub_no"], data.iloc[0:0])
        pub_df = _combine(resp, defect_by_pub.get(row["pub_no"]))
        result, rows = _auto_judge(pub_df, at, specs)
        df.at[i, "auto_result"] = aj.OVERALL_LABEL[result]
        df.at[i, "auto_fail_params"] = ", ".join(r["title"] for r in rows if r["result"] == "FAIL")


def _defect_long(d: pd.DataFrame | None) -> pd.DataFrame:
    """Defect(Wafer × 유형별 개수) → 계측값과 같은 모양의 줄. 줄 = 합계 + 많은 유형 DEFECT_TOP개 + 나머지 '기타'.
    검사한 Wafer에 그 유형 행이 없으면 0개로 채운다 (0을 빼면 평균이 부풀려진다)."""
    if d is None or d.empty:
        return pd.DataFrame(columns=_LONG)
    d = d.copy()
    d["inspected_at"] = pd.to_datetime(d["inspected_at"], utc=True)
    d["defect_class"] = d["defect_class"].astype(str)
    index = ["inspect_step", "lot", "wafer", "inspected_at", *src.LEGEND_COLUMNS]
    for c in index:
        if isinstance(d[c].dtype, pd.CategoricalDtype):
            d[c] = d[c].astype(str)
    wide = d.pivot_table(index=index, columns="defect_class", values="count", aggfunc="sum", fill_value=0)
    order = wide.sum().sort_values(ascending=False, kind="stable")
    top = [str(c) for c in order.index[: config.DEFECT_TOP]]
    rest = [c for c in wide.columns if c not in top]
    parts: dict[str, pd.Series] = {DEFECT_TOTAL: wide.sum(axis=1), **{f"Defect {c}": wide[c] for c in top}}
    if rest:
        parts["Defect 기타"] = wide[rest].sum(axis=1)
    frames = [ser.rename("value").reset_index().assign(item=name) for name, ser in parts.items()]
    out = pd.concat(frames, ignore_index=True).rename(columns={"inspect_step": "metro_step", "inspected_at": "measured_at"})
    out["value"] = out["value"].astype(float)
    out["kind"] = "defect"
    return out[_LONG]


def _combine(response: pd.DataFrame, defect_raw: pd.DataFrame | None) -> pd.DataFrame:
    """Response 줄 다음에 Defect 줄 (팝업 그래프 순서 = 자동판정 줄 순서)"""
    resp = response.assign(kind="response")
    for c in ("metro_step", "item", *src.LEGEND_COLUMNS):
        if c in resp and isinstance(resp[c].dtype, pd.CategoricalDtype):
            resp[c] = resp[c].astype(str)
    defect = _defect_long(defect_raw)
    if defect.empty:
        return resp
    return pd.concat([resp, defect], ignore_index=True) if len(resp) else defect


def _window_closed(at: pd.Timestamp) -> bool:
    return datetime.now(UTC) >= at + timedelta(days=WINDOW_DAYS)


_BASE_RULES = {"response": config.AUTO_JUDGE_RULES, "defect": config.DEFECT_RULES,
               "yield": config.YIELD_RULES, "bin": config.BIN_RULES}


def _auto_judge(df: pd.DataFrame, at: pd.Timestamp, specs: dict[tuple[str, str], aj.Spec],
                closed: bool | None = None) -> tuple[str, list[dict[str, Any]]]:
    """변경점 하나: (계측 스텝, 파라미터)마다 autojudge.evaluate → (전체 결과, 줄별 결과). 줄 순서는 팝업과 같다."""
    rows: list[dict[str, Any]] = []
    for (kind, step, item), g in df.groupby(["kind", "metro_step", "item"], sort=False, observed=True):
        step, name = str(step), str(item)
        base = _BASE_RULES[str(kind)]
        rules = aj.rules_for(name, step, base, config.AUTO_JUDGE_OVERRIDES)
        r = aj.evaluate(g[["measured_at", "value"]], at, specs.get((step, name)), rules)
        rows.append({"row": aj.series_key(step, name), "title": name, "step": step, "kind": kind, **r.as_dict()})
    return aj.overall([r["result"] for r in rows], _window_closed(at) if closed is None else closed), rows


async def _change_info(ctx: ProjectContext, pub_no: str) -> dict[str, Any]:
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/change_info", {"pub_no": pub_no})
    if raw.empty:
        raise AppError(ErrorCode.NOT_FOUND, "해당 변경점을 찾을 수 없습니다.")
    row = conform(raw, src.ITEMS, "starrocks").iloc[0].to_dict()
    row["change_date"] = pd.to_datetime(row["change_date"], utc=True)  # 시간대 없는 값은 UTC로 본다 (TODO: 원본 시간대 확인)
    return row


def _change_line(at: pd.Timestamp) -> dict[str, Any]:
    """변경 시점 세로선 (Plotly layout). 색은 지정하지 않는다: ChartCard가 테마 색(--chart-axis)을 입힌다."""
    x = at.isoformat()
    return {
        "shapes": [{"type": "line", "xref": "x", "yref": "paper", "x0": x, "x1": x, "y0": 0, "y1": 1,
                    "line": {"dash": "dash", "width": 1.5}}],
        "annotations": [{"x": x, "xref": "x", "y": 1, "yref": "paper", "text": "변경", "showarrow": False,
                         "yanchor": "bottom", "font": {"size": 11}}],
    }


async def item_detail(ctx: ProjectContext, key: str) -> ItemDetail:
    try:
        attrs = parse_target_key(key)
        pub_no = attrs["pub_no"]
    except (ValueError, KeyError) as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, "잘못된 항목 키입니다.") from exc
    info = await _change_info(ctx, pub_no)
    if attrs.get("stage") == "YIELD":
        return await _yield_detail(ctx, key, pub_no, info)
    at: pd.Timestamp = info["change_date"]
    params = {
        "pre_process": info["pre_process"], "affected_process": info["affected_process"],
        "from": (at - timedelta(days=WINDOW_DAYS)).to_pydatetime(), "to": (at + timedelta(days=WINDOW_DAYS)).to_pydatetime(),
    }
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/item_detail", params)
    raw_d = await ctx.connectors.starrocks.query(f"{PROJECT}/defect_detail", params)
    if raw.empty and raw_d.empty:
        raise AppError(ErrorCode.NOT_FOUND, "변경 전후 기간에 영향공정 계측·Defect 데이터가 없습니다.")
    resp = conform(raw, src.DETAIL, "starrocks") if not raw.empty else pd.DataFrame(columns=_LONG[:-1])
    resp["measured_at"] = pd.to_datetime(resp["measured_at"], utc=True)
    df = _combine(resp, conform(raw_d, src.DEFECT, "starrocks") if not raw_d.empty else None)

    units = {name: unit for name, unit in src.METRO_ITEMS.get(info["affected_process"], [])}
    auto_result, auto_rows = _auto_judge(df, at, await _specs(ctx))
    datasets, charts, shift = _build_rows(
        df, at, {"response": f"Response · {info['affected_process']} 계측", "defect": "Defect"},
        lambda kind, name: "ea" if kind == "defect" else units.get(name), "계측 시각")
    return ItemDetail(
        target_key=key,
        attrs={"pub_no": pub_no},
        data_as_of=datetime.now(UTC),
        fields={**_info_fields(info), "shift": shift},
        datasets=datasets,
        charts=charts,
        auto_judgment=_auto_payload(auto_result, auto_rows, at),
    )


async def _yield_detail(ctx: ProjectContext, key: str, pub_no: str, info: dict[str, Any]) -> ItemDetail:
    """수율 판정 팝업: 수율 %와 불량 Bin 비율 줄. x는 사전공정 통과 시각"""
    at: pd.Timestamp = info["change_date"]
    lags = await _lags(ctx)
    due = ys.due_date(at, lags.get(str(info["pre_process"])), WINDOW_DAYS)
    summary = await _yield_summary(ctx, pub_no, str(info["pre_process"]), at, due)
    df = ys.yield_long(summary, at, config.YIELD_BIN_TOP)
    if df.empty:
        raise AppError(ErrorCode.NOT_FOUND, "아직 이 변경점의 수율 데이터가 없습니다.")
    today = datetime.now(KST).date()
    rate = ys.collection_rate(summary, at, WINDOW_DAYS)
    ready = _ready(due, today, rate)
    auto_result, auto_rows = _auto_judge(df, at, {}, closed=ready)
    datasets, charts, shift = _build_rows(df, at, {"yield": "수율", "bin": "불량 Bin 비율"},
                                          lambda _kind, _name: "%", "사전공정 통과 시각")
    note = None if ready else _collecting_note(due, rate)
    return ItemDetail(
        target_key=key,
        attrs={"pub_no": pub_no, "stage": "YIELD"},
        data_as_of=datetime.now(UTC),
        fields={**_info_fields(info), "shift": shift, "yield_due": due.isoformat() if due else None,
                "yield_rate": rate},
        datasets=datasets,
        charts=charts,
        auto_judgment=_auto_payload(auto_result, auto_rows, at, note=note, window_note=False),
    )


def _collecting_note(due: date | None, rate: float | None) -> str:
    if due is None:
        return "수율 예정일 정보 없음"
    shown = f"변경 후 Wafer 수율 수집률 {rate:.0%}" if rate is not None else "변경 후 Wafer 수율 없음"
    until = due + timedelta(days=config.YIELD_GRACE_DAYS)
    return (f"수율 수집 중: {shown} (기준 {config.YIELD_MIN_COLLECTION:.0%}, "
            f"예정일 {due:%m-%d}, 늦어도 {until:%m-%d}부터 판정 가능)")


def _info_fields(info: dict[str, Any]) -> dict[str, Any]:
    return {
        "change_date": info["change_date"].isoformat(), "pre_process": info["pre_process"],
        "affected_process": info["affected_process"], "comment": info.get("comment") or "",
        "change_eqp": info.get("change_eqp"), "change_rcp": info.get("change_rcp"),
        "change_chamber": info.get("change_chamber"),
    }


def _build_rows(df: pd.DataFrame, at: pd.Timestamp, groups: dict[str, str], unit_of: Any, x_label: str
                ) -> tuple[dict[str, dict[str, list[Any]]], list[ChartSpec], dict[str, Any]]:
    """줄(kind, 스텝, 항목)마다 [시간 스캐터 | 변경 전/후 박스 | 통계 요약표]. 줄 순서 = _auto_judge 순서."""
    df = df.copy()
    df["phase"] = np.where(df["measured_at"] < at, PHASES[0], PHASES[1])
    keep = ["measured_at", "value", "phase", "lot", "wafer", *src.LEGEND_COLUMNS]
    datasets: dict[str, dict[str, list[Any]]] = {}
    charts: list[ChartSpec] = []
    shift: dict[str, Any] = {}
    line = _change_line(at)
    phase_order = {"xaxis": {"categoryorder": "array", "categoryarray": list(PHASES)}}
    # 같은 파라미터를 여러 스텝에서 계측할 수 있으므로 (계측 스텝, 파라미터)마다 한 줄
    for (kind, step, item), g in df.groupby(["kind", "metro_step", "item"], sort=False, observed=True):
        name, step = str(item), str(step)
        row = aj.series_key(step, name)
        g = g.sort_values("measured_at")
        out = g[keep].copy()
        out["measured_at"] = out["measured_at"].map(lambda t: t.isoformat())
        datasets[row] = {c: out[c].astype(object).where(out[c].notna(), None).tolist() for c in keep}
        unit = unit_of(str(kind), name)
        label = f"{name}" + (f" ({unit})" if unit else "")
        # 모든 칸에 파라미터 이름 + 스텝 이름을 단다. 박스는 범례 기준별로 나란히, 범례는 스캐터에만 표시
        common = {"group": groups[str(kind)], "row": row, "subtitle": step, "data_ref": row, "y": "value",
                  "y_label": label}
        charts.append(ChartSpec(
            id=row, title=label, kind="scatter", x="measured_at", x_label=x_label, figure={"layout": line}, **common,
        ))
        charts.append(ChartSpec(
            id=f"{row}_box", title=f"{label} · 변경 전/후", kind="box", x="phase", x_label="",
            figure={"layout": {"boxmode": "group", "showlegend": False, **phase_order}}, **common,
        ))
        charts.append(ChartSpec(
            id=f"{row}_stats", title=f"{label} · 통계 요약", kind="stats", x="phase", figure={"layout": phase_order},
            **common,
        ))
        before = g.loc[g["measured_at"] < at, "value"].mean()
        after = g.loc[g["measured_at"] >= at, "value"].mean()
        shift[f"{step} / {name}"] = {"before": _r(before), "after": _r(after), "n": int(g["value"].notna().sum())}
    return datasets, charts, shift


def _auto_payload(result: str, rows: list[dict[str, Any]], at: pd.Timestamp, note: str | None = None,
                  window_note: bool = True) -> AutoJudgment:
    """팝업용 자동판정. 검사의 metrics(숫자)는 판정 근거에만 남기고 화면용 글자만 보낸다.
    window_note: Inline은 변경 후 비교 기간이 끝나지 않았으면 '수집 중' 안내를 붙인다 (수율은 note를 직접 준다)."""
    if window_note and not _window_closed(at):
        days = max(0, min(WINDOW_DAYS, (datetime.now(UTC) - at.to_pydatetime()).days))
        note = f"데이터 수집 중: 변경 후 {WINDOW_DAYS}일 중 {days}일"
    fails = sum(r["result"] == "FAIL" for r in rows)
    return AutoJudgment.model_validate({
        "result": result, "label": aj.OVERALL_LABEL[result], "note": note,
        "fail_count": fails, "total": len(rows),
        "rows": [{"row": r["row"], "title": r["title"], "step": r["step"], "result": r["result"],
                  "checks": [{k: c[k] for k in ("name", "label", "result", "value", "threshold")} for c in r["checks"]],
                  "metrics": {c["name"]: _finite(c["metrics"]) for c in r["checks"]}} for r in rows],
    })


def _finite(m: dict[str, Any]) -> dict[str, Any]:
    """JSON(판정 근거 JSONB)에 넣을 수 있게 inf·NaN은 None으로."""
    return {k: (None if isinstance(v, float) and not np.isfinite(v) else v) for k, v in m.items()}


def _r(v: float) -> float | None:
    return None if pd.isna(v) else round(float(v), 4)


def judgment_evidence(detail: ItemDetail) -> dict[str, Any]:
    """판정 당시 변경 정보, 항목별 변경 전후 평균, 자동판정(정합성 확인용: 전체 결과 + Fail 줄의 검사 값)을 남긴다."""
    f = detail.fields
    ev: dict[str, Any] = {"stage": "yield" if detail.attrs.get("stage") == "YIELD" else "main"}
    ev |= {k: f.get(k) for k in ("change_date", "pre_process", "affected_process", "change_eqp", "change_rcp",
                                "change_chamber", "shift")}
    auto = detail.auto_judgment
    rows = auto.rows if auto else []
    ev["auto_judgment"] = {
        "result": auto.result if auto else None,
        "fail": {r.row: r.metrics for r in rows if r.result == "FAIL"},
        "na": [r.row for r in rows if r.result == "NA"],
    }
    return ev


def finalize_rows(rows: list[dict[str, Any]], stage: str) -> None:
    """core가 단계별 판정(stage_judgments)을 붙인 뒤 부른다: '최종', Inline 리스트 '수율', 수율 리스트 'Inline 판정'"""
    labels = {rc.code: rc.label for rc in config.project.result_codes}
    ys.finalize_rows(rows, stage, labels, datetime.now(KST).date())


async def build_yield_summary(ctx: ProjectContext, run_id: int | None = None, params: dict[str, Any] | None = None
                              ) -> dict[str, Any]:
    """배치: 최근 YIELD_LOOKBACK_DAYS일 변경점 중 수율 예정일이 지난 건의 수율 요약을 다시 만들어 캐시에 둔다.
    리스트·팝업은 이 캐시를 읽으므로 수율 원본을 화면에서 직접 읽지 않는다."""
    today = datetime.now(KST).date()
    raw = await ctx.connectors.starrocks.query(
        f"{PROJECT}/items", {"from": today - timedelta(days=config.YIELD_LOOKBACK_DAYS), "to": today + timedelta(days=1)})
    changes = conform(raw, src.ITEMS, "starrocks")
    lags = await _lags(ctx)
    done = 0
    for c in changes.itertuples():
        at = pd.to_datetime(c.change_date, utc=True)
        due = ys.due_date(at, lags.get(str(c.pre_process)), WINDOW_DAYS)
        if ys.is_due(due, today):  # 수집 중인 건도 다시 만들어야 수집률이 오른다
            await _yield_summary(ctx, str(c.pub_no), str(c.pre_process), at, due, force=True)
            done += 1
    return {"rows": done, "data_as_of": datetime.now(UTC)}  # 배치 기록: 요약을 만든 변경점 수
