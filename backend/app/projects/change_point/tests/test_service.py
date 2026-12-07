from datetime import date, timedelta

import pandas as pd
import pytest

from app.connectors import get_connectors
from app.core.errors import AppError
from app.core.project import ProjectContext, get_project
from app.core.target_key import make_target_key
from app.projects.change_point import fakes
from app.projects.change_point import schemas_source as src

CODE = "change_point"


@pytest.fixture
def ctx() -> ProjectContext:
    return ProjectContext(project=get_project(CODE).project, connectors=get_connectors())


async def test_list_items_columns_keys_and_period(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    df = await module.list_items(ctx, {})  # 기본 30일
    assert 0 < len(df) < 60
    after_judgments = {"yield_status", "final_status"}  # 판정을 붙인 뒤 finalize_rows가 채운다 (tests/test_stages.py)
    for col in [c.name for c in module.project.columns if c.name not in after_judgments]:
        assert col in df.columns
    rows = df.head(2).to_dict("records")
    for r in rows:
        r["stage_judgments"] = {"main": None, "yield": None}
    module.finalize_rows(rows, "main")
    assert all(after_judgments <= r.keys() for r in rows)
    keys = {make_target_key(r, module.project.target_key_fields) for r in df[["pub_no"]].to_dict("records")}
    assert len(keys) == len(df), "pub_no가 중복되면 안 된다"
    assert (df["comment"] == "").any(), "빈 코멘트는 빈 문자열로 보낸다"

    to = date.today() + timedelta(days=1)
    wide = await module.list_items(ctx, {"from": (to - timedelta(days=60)).isoformat(), "to": to.isoformat()})
    assert len(wide) == 60


async def test_item_detail_scatter_and_box_per_metro_item(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    detail = await module.item_detail(ctx, "PUB_NO=PUB-00002")
    proc = detail.fields["affected_process"]
    step = f"{fakes.PRODUCT} {src.METRO_STEP_NAMES[proc]}"
    keys = [f"{step} {i} - WAFER|{i}" for i, _ in src.METRO_ITEMS[proc]]
    # (계측 스텝, 파라미터)마다 한 줄: [스캐터, 박스, 통계 요약표]. Defect 줄은 그 뒤 'Defect' 그룹 (test_autojudge)
    response = [c for c in detail.charts if (c.group or "").startswith("Response")]
    assert [(c.id, c.kind, c.row) for c in response] == [
        x for k in keys for x in ((k, "scatter", k), (f"{k}_box", "box", k), (f"{k}_stats", "stats", k))
    ]
    # 모든 칸에 파라미터 이름(제목)과 계측 스텝 이름(부제목)
    for c in detail.charts:
        step_name, param = (c.row or "").split("|")
        assert c.title.startswith(param) and c.subtitle == step_name
    assert all(c.x == "phase" for c in detail.charts if c.kind == "stats")
    assert module.project.default_color_by == "phase", "팝업은 변경 전/후 범례로 시작한다"
    at = pd.Timestamp(detail.fields["change_date"])
    for box in (c for c in detail.charts if c.kind == "box"):
        data = detail.datasets[box.data_ref or ""]
        assert box.x == "phase" and set(data["phase"]) == {"변경 전", "변경 후"}
        times = pd.to_datetime(pd.Series(data["measured_at"]), utc=True)
        assert ((times < at) == (pd.Series(data["phase"]) == "변경 전")).all(), "변경 전/후 구분이 변경 시점과 맞아야 한다"
    for chart in (c for c in detail.charts if c.kind == "scatter"):
        data = detail.datasets[chart.data_ref or ""]
        assert chart.x == "measured_at" and chart.y == "value"
        assert set(module.project.color_by) <= data.keys(), "범례 기준(사전공정 장비·RCP·Chamber)이 데이터에 있어야 한다"
        times = pd.to_datetime(pd.Series(data["measured_at"]), utc=True)
        assert times.min() < at <= times.max(), "변경 전후 데이터가 모두 있어야 한다"
        assert chart.figure and chart.figure["layout"]["shapes"][0]["x0"] == at.isoformat()


async def test_shifted_change_shows_in_evidence(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    detail = await module.item_detail(ctx, "PUB_NO=PUB-00002")  # 가짜 데이터: 변경 후 변경 장비 Wafer만 상승
    ev = module.judgment_evidence(detail)
    assert ev["change_eqp"] and ev["affected_process"]
    first = next(iter(ev["shift"].values()))
    assert first["after"] > first["before"]


async def test_big_item_and_unknown_key(ctx: ProjectContext) -> None:
    module = get_project(CODE)
    detail = await module.item_detail(ctx, "PUB_NO=PUB-00001")
    assert max(len(d["value"]) for d in detail.datasets.values()) >= 1500  # scattergl 전환 확인용
    with pytest.raises(AppError):
        await module.item_detail(ctx, "PUB_NO=PUB-99999")
