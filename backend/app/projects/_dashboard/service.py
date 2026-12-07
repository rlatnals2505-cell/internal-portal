# 템플릿: make new-project name=xxx kind=dashboard 로 복사해서 쓴다. __project__ / __Project Name__ 이 자동 치환된다.
"""__Project Name__ 데이터 가공 (대시보드형).

프레임워크가 부르는 함수:
- load_data(ctx, filters) -> DataFrame         : 원본 조회. 결과는 core가 캐시한다. df.attrs["data_as_of"]에 데이터 기준시각
- build_dashboard(df, filters) -> Dashboard     : 화면 구성. 기본은 아래 세 가지
    1) KPI: 지표마다 최근 일자 값 + 전일 대비 변화
    2) 그래프: 지표마다 한 줄 [일자별 추이(묶음 기준별 선) | 기간 합계·평균(묶음 기준별 막대)]
    3) 요약표: 묶음 기준 값 × 지표 (기간 합계·평균)

모든 컬럼 이름은 schemas_source.py에서 온다. 기존 웹의 가공 로직(pandas)은 _shape 에 옮긴다.
다른 그래프(예: 목표선, 누적 막대)가 필요하면 build_dashboard의 charts에 ChartSpec을 더한다.
"""

from datetime import UTC, date, datetime, timedelta
from functools import partial
from typing import Any
from zoneinfo import ZoneInfo

import pandas as pd

from app.core.errors import AppError, ErrorCode
from app.core.project import ProjectContext
from app.core.schemas import ChartSpec, ColumnSpec, Dashboard, DashboardTable, Kpi
from app.core.source_schema import conform
from app.projects.__project__ import schemas_source as src

PROJECT = "__project__"
KST = ZoneInfo("Asia/Seoul")  # 사용자 기준 '오늘'. UTC로 계산하면 KST 00~09시에 오늘 데이터가 빠진다.
DEFAULT_DAYS = 30


def _period(filters: dict[str, Any]) -> tuple[date, date]:
    today = datetime.now(KST).date()
    try:
        d_to = date.fromisoformat(filters["to"]) if filters.get("to") else today + timedelta(days=1)
        d_from = date.fromisoformat(filters["from"]) if filters.get("from") else d_to - timedelta(days=DEFAULT_DAYS)
    except ValueError as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, "기간 형식은 YYYY-MM-DD입니다.") from exc
    if (d_to - d_from).days > 366:
        raise AppError(ErrorCode.VALIDATION_ERROR, "조회 기간은 1년 이내로 지정해 주세요.")
    return d_from, d_to


# ---------------------------------------------------------------- 원본 조회
async def load_data(ctx: ProjectContext, filters: dict[str, Any]) -> pd.DataFrame:
    d_from, d_to = _period(filters)
    raw = await ctx.connectors.starrocks.query(f"{PROJECT}/data", {"from": d_from, "to": d_to})
    df = _shape(conform(raw, src.DATA, "starrocks"))
    df.attrs["data_as_of"] = datetime.now(UTC).isoformat()  # TODO: 원본 적재 시각이 있으면 그 값
    return df


def _shape(df: pd.DataFrame) -> pd.DataFrame:
    """기존 웹의 가공(단위 변환, 계산 지표 등)을 여기에 옮긴다."""
    return df


# ---------------------------------------------------------------- 화면 구성
def _agg(values: pd.Series, how: str) -> float | None:
    """합계·평균. 값이 하나도 없으면 None (pandas sum은 0을 돌려줘서 그래프가 0으로 떨어진다)."""
    v = values.dropna()
    if v.empty:
        return None
    return round(float(v.sum() if how == "sum" else v.mean()), 4)


def build_dashboard(df: pd.DataFrame, filters: dict[str, Any]) -> Dashboard:
    dim = src.DIMENSIONS[0]
    df = df.copy()
    df[src.DATE_COLUMN] = pd.to_datetime(df[src.DATE_COLUMN]).dt.strftime("%Y-%m-%d")
    df[dim] = df[dim].astype(str)

    kpis: list[Kpi] = []
    charts: list[ChartSpec] = []
    datasets: dict[str, dict[str, list[Any]]] = {}
    table: dict[str, dict[str, Any]] = {}
    for name, unit, how in src.METRICS:
        g = df[df["metric"].astype(str) == name]
        label = f"{name} ({unit})" if unit else name
        days = sorted(g[src.DATE_COLUMN].unique())

        # 1) KPI: 최근 일자 vs 그 전 일자
        last = _agg(g.loc[g[src.DATE_COLUMN] == days[-1], "value"], how) if days else None
        prev = _agg(g.loc[g[src.DATE_COLUMN] == days[-2], "value"], how) if len(days) > 1 else None
        kpis.append(Kpi(label=name, value=last, unit=unit, digits=src.DIGITS,
                        delta=None if last is None or prev is None else round(last - prev, 4),
                        delta_label="전일 대비", hint=f"기준일 {days[-1][5:]}" if days else None))

        # 2) 그래프: 일자 × 묶음 기준 추이, 묶음 기준별 기간 값
        agg = partial(_agg, how=how)  # 값이 모두 빈 날은 0이 아니라 빈 값
        daily = g.groupby([src.DATE_COLUMN, dim], observed=True)["value"].agg(agg).reset_index()
        datasets[f"{name}_daily"] = {c: daily[c].astype(object).where(daily[c].notna(), None).tolist()
                                     for c in (src.DATE_COLUMN, dim, "value")}
        by_dim = g.groupby(dim, observed=True)["value"].agg(agg).reset_index()
        datasets[f"{name}_by_dim"] = {c: by_dim[c].astype(object).where(by_dim[c].notna(), None).tolist()
                                      for c in (dim, "value")}
        period = "기간 합계" if how == "sum" else "기간 평균"
        charts += [
            ChartSpec(id=f"{name}_trend", title=label, subtitle=f"일자별 {'합계' if how == 'sum' else '평균'}",
                      kind="line", row=name, data_ref=f"{name}_daily", x=src.DATE_COLUMN,
                      x_label=src.LABELS.get(src.DATE_COLUMN), y="value", y_label=label),
            ChartSpec(id=f"{name}_by_dim", title=label, subtitle=f"{src.LABELS.get(dim, dim)}별 {period}",
                      kind="bar", row=name, data_ref=f"{name}_by_dim", x=dim,
                      x_label=src.LABELS.get(dim, dim), y="value", y_label=label),
        ]

        # 3) 요약표
        for r in by_dim.itertuples(index=False):
            table.setdefault(str(getattr(r, dim)), {dim: str(getattr(r, dim))})[name] = (
                None if pd.isna(r.value) else round(float(r.value), 4))

    columns = [ColumnSpec(name=dim, label=src.LABELS.get(dim, dim))] + [
        ColumnSpec(name=name, label=f"{name} ({unit})" if unit else name, kind="number", digits=src.DIGITS)
        for name, unit, _ in src.METRICS
    ]
    return Dashboard(
        data_as_of=None,  # core가 load_data의 df.attrs["data_as_of"]로 채운다
        kpis=kpis,
        charts=charts,
        datasets=datasets,
        tables=[DashboardTable(id="by_dim", title=f"{src.LABELS.get(dim, dim)}별 요약", columns=columns,
                               rows=[table[k] for k in sorted(table)])],
    )
