import pytest

from app.connectors import get_connectors
from app.core.project import ProjectContext, get_project
from app.core.target_key import make_target_key


@pytest.fixture
def ctx() -> ProjectContext:
    return ProjectContext(project=get_project("__project__").project, connectors=get_connectors())


async def test_list_items_has_columns_and_keys(ctx: ProjectContext) -> None:
    module = get_project("__project__")
    df = await module.list_items(ctx, {})
    assert len(df) == 100
    for col in [c.name for c in module.project.columns]:
        assert col in df.columns
    keys = {make_target_key(r, module.project.target_key_fields) for r in df[["lot", "wafer"]].to_dict("records")}
    assert len(keys) == len(df), "target_key가 중복되면 안 된다"


async def test_item_detail_charts_share_dataset(ctx: ProjectContext) -> None:
    module = get_project("__project__")
    detail = await module.item_detail(ctx, "LOT=A0001|WAFER=1")
    assert len(detail.charts) >= 30
    die = detail.datasets["die"]
    assert len(die["ref_value"]) == 5000  # 성능 검증용 최대 항목
    for chart in detail.charts:
        assert chart.data_ref == "die"
        if chart.y:
            assert chart.y in die
    assert set(module.project.color_by) <= die.keys()
