# 템플릿: make new-project name=xxx kind=dashboard 로 복사해서 쓴다. __project__ / __Project Name__ 이 자동 치환된다.
"""schemas_source.py 정의와 대시보드 결과가 맞는지 확인한다 (가짜 커넥터).

컬럼을 바꿔도 이 테스트는 그대로 통과해야 한다. 프로젝트 고유 계산 규칙은 아래에 테스트를 더한다.
"""

import pytest

from app.connectors import get_connectors
from app.core.project import ProjectContext, get_project
from app.projects.__project__ import schemas_source as src

CODE = "__project__"


@pytest.fixture
def ctx() -> ProjectContext:
    return ProjectContext(project=get_project(CODE).project, connectors=get_connectors())


async def test_load_data_matches_schema(ctx: ProjectContext) -> None:
    module = get_project(CODE, "dashboard")
    df = await module.load_data(ctx, {})  # type: ignore[misc]
    assert len(df) > 0
    assert {c.name for c in src.DATA} <= set(df.columns)


async def test_dashboard_has_kpi_chart_table_per_metric(ctx: ProjectContext) -> None:
    module = get_project(CODE, "dashboard")
    df = await module.load_data(ctx, {})  # type: ignore[misc]
    out = module.build_dashboard(df, {})  # type: ignore[misc]
    metrics = [m for m, _, _ in src.METRICS]
    assert [k.label for k in out.kpis] == metrics
    assert all(k.value is not None for k in out.kpis)
    for chart in out.charts:
        data = out.datasets[chart.data_ref or ""]
        assert chart.x in data and chart.y in data
        assert module.project.default_color_by in data, "범례 기준(DIMENSIONS[0])이 그래프 데이터에 있어야 한다"
    table = out.tables[0]
    assert table.rows and {c.name for c in table.columns} >= set(metrics)
