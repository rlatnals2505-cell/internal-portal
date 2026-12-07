"""__Project Name__ 데이터 가공 (예시).

프레임워크가 부르는 함수:
- list_items(ctx, filters) -> DataFrame : 판정 대상 리스트. df.attrs["data_as_of"]에 데이터 기준시각
- item_detail(ctx, key) -> ItemDetail    : 팝업 상세 + 그래프 데이터 (컬럼 단위)
- judgment_evidence(detail) -> dict      : 판정 저장 시 근거로 남길 요약값 (수 KB 이내)
배치 함수:
- source_ready(ctx) -> bool, build_daily_summary(ctx, run_id, params) -> {"rows", "data_as_of"}
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pandas as pd

from app.core.errors import AppError, ErrorCode
from app.core.project import ProjectContext
from app.core.schemas import ChartSpec, ItemDetail
from app.core.source_schema import conform
from app.core.target_key import parse_target_key
from app.projects.__project__ import schemas_source as src

PROJECT = "__project__"


KST = ZoneInfo("Asia/Seoul")  # 사용자 기준 '오늘'. UTC로 계산하면 KST 00~09시에 오늘 데이터가 빠진다.


def _period(filters: dict[str, Any]) -> tuple[date, date]:
    today = datetime.now(KST).date()
    try:
        d_to = date.fromisoformat(filters["to"]) if filters.get("to") else today + timedelta(days=1)
        d_from = date.fromisoformat(filters["from"]) if filters.get("from") else d_to - timedelta(days=60)
    except ValueError as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, "기간 형식은 YYYY-MM-DD입니다.") from exc
    if (d_to - d_from).days > 366:
        raise AppError(ErrorCode.VALIDATION_ERROR, "조회 기간은 1년 이내로 지정해 주세요.")
    return d_from, d_to


async def list_items(ctx: ProjectContext, filters: dict[str, Any]) -> pd.DataFrame:
    d_from, d_to = _period(filters)
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/items", {"from": d_from, "to": d_to})
    df = conform(raw, src.ITEMS, "starrocks")
    df["yield_pct"] = df["yield_pct"].round(2)
    df.attrs["data_as_of"] = datetime.now(UTC).isoformat()  # TODO: 배치 결과의 data_as_of 사용
    return df


async def item_detail(ctx: ProjectContext, key: str) -> ItemDetail:
    try:
        attrs = parse_target_key(key)
        lot, wafer = attrs["lot"], int(attrs["wafer"])
    except (ValueError, KeyError) as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, "잘못된 항목 키입니다.") from exc
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/item_detail", {"lot": lot, "wafer": wafer})
    if raw.empty:
        raise AppError(ErrorCode.NOT_FOUND, "해당 항목의 평가 데이터가 없습니다.")
    df = conform(raw, src.DETAIL, "starrocks")

    # 30개 그래프가 같은 행을 공유하므로 데이터셋은 하나, 그래프는 컬럼만 다르게 지정
    keep = ["die_x", "die_y", "ref_value", *src.CHART_GROUP_BY, *[f"p{i:02d}" for i in range(1, src.N_PARAMS + 1)]]
    dataset = {c: df[c].astype(object).where(df[c].notna(), None).tolist() for c in keep}
    charts = [
        ChartSpec(id=f"p{i:02d}", title=f"P{i:02d} vs REF", kind="scatter", group=_group(i),
                  x="ref_value", y=f"p{i:02d}", x_label="REF", y_label=f"P{i:02d}", data_ref="die")
        for i in range(1, src.N_PARAMS + 1)
    ]
    charts.append(ChartSpec(id="p01_box", title="P01 분포", kind="box", group="요약", y="p01", data_ref="die"))
    return ItemDetail(
        target_key=key,
        attrs={"lot": lot, "wafer": wafer},
        data_as_of=datetime.now(UTC),
        fields={"die_count": len(df), "p01_mean": round(float(df["p01"].mean()), 3)},
        datasets={"die": dataset},
        charts=charts,
    )


def _group(i: int) -> str:
    return "전기적 특성" if i <= 10 else "공정" if i <= 20 else "계측"


def judgment_evidence(detail: ItemDetail) -> dict[str, Any]:
    return {k: detail.fields.get(k) for k in ("die_count", "p01_mean")}


# ---------------------------------------------------------------- 배치
async def source_ready(ctx: ProjectContext) -> bool:
    df = await ctx.connectors.starrocks.query(f"{PROJECT}/source_ready", {})
    if df.empty or pd.isna(df["max_ts"].iloc[0]):
        return False
    max_ts = pd.to_datetime(df["max_ts"].iloc[0], utc=True)
    return max_ts.date() >= (datetime.now(UTC) - timedelta(days=1)).date()


async def build_daily_summary(ctx: ProjectContext, run_id: int, params: dict[str, Any]) -> dict[str, Any]:
    """TODO: 결과를 prj___project__.daily_summary에 COPY로 적재 (batch_run_id=run_id)."""
    df = await list_items(ctx, {})
    return {"rows": len(df), "data_as_of": datetime.now(UTC)}
