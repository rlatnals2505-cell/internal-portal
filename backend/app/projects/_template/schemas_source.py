"""원본 컬럼 정의 (예시). 기존 앱 SQL의 실제 컬럼에 맞춰 수정한다."""

from app.core.source_schema import SourceColumn

EQPS = [f"EQ{i:02d}" for i in range(1, 9)]
RECIPES = [f"R{i}" for i in range(1, 13)]
CHAMBERS = ["CH-A", "CH-B", "CH-C", "CH-D"]
PRODUCTS = ["P100", "P200", "P300"]
N_PARAMS = 30  # 팝업 스캐터 개수
CHART_GROUP_BY = ["eqp", "recipe", "chamber"]  # 범례 기준 후보 (config.color_by와 일치)

ITEMS = [
    SourceColumn("lot", "str", pattern="A{:04d}"),
    SourceColumn("wafer", "int", low=1, high=26),
    SourceColumn("product", "category", choices=PRODUCTS),
    SourceColumn("eqp", "category", choices=EQPS),
    SourceColumn("recipe", "category", choices=RECIPES),
    SourceColumn("yield_pct", "float", low=80, high=100),
    SourceColumn("fail_die", "int", low=0, high=120),
    SourceColumn("measured_at", "datetime"),
]

DETAIL = [
    SourceColumn("die_x", "int", low=-15, high=15),
    SourceColumn("die_y", "int", low=-15, high=15),
    SourceColumn("eqp", "category", choices=EQPS),
    SourceColumn("recipe", "category", choices=RECIPES),
    SourceColumn("chamber", "category", choices=CHAMBERS),
    SourceColumn("ref_value", "float", low=0, high=10),
    *[SourceColumn(f"p{i:02d}", "float", low=0, high=10) for i in range(1, N_PARAMS + 1)],
]
