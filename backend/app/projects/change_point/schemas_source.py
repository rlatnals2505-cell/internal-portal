"""원본 컬럼 정의. 실제 변경점 시스템·계측 테이블 컬럼에 맞춰 수정한다.

- ITEMS: 변경점 리스트 (변경 1건 = 판정 1건, 고유값 pub_no)
- DETAIL: 영향공정 계측값 (Wafer 단위). 각 Wafer가 사전공정에서 거친 장비·RCP·Chamber를 함께 가져온다.
"""

from app.core.source_schema import SourceColumn

PRE_PROCESSES = ["CVD", "ETCH", "CMP", "PHOTO", "IMP"]
AFFECTED_PROCESSES = ["CMP", "PHOTO", "ETCH", "METAL", "CLEAN"]
PRE_EQPS = [f"EQ{i:02d}" for i in range(1, 7)]
PRE_RCPS = [f"RCP{i}" for i in range(1, 6)]
PRE_CHAMBERS = ["CH-A", "CH-B", "CH-C", "CH-D"]

# 영향공정별 계측 항목 (팝업 그래프 1개 = 계측 항목 1개). 실제 항목·단위로 교체한다.
METRO_ITEMS: dict[str, list[tuple[str, str]]] = {
    "CMP": [("THK", "Å"), ("RANGE", "Å"), ("DISH", "Å")],
    "PHOTO": [("CD", "nm"), ("OVL_X", "nm"), ("OVL_Y", "nm")],
    "ETCH": [("CD", "nm"), ("DEPTH", "Å"), ("PROFILE", "°")],
    "METAL": [("RS", "Ω/□"), ("THK", "Å")],
    "CLEAN": [("PARTICLE", "ea"), ("RESIDUE", "ea")],
}

# 영향공정별 계측 스텝 이름(가짜 데이터용). 실제 스텝 이름은 계측 테이블의 metro_step 컬럼에서 온다.
# 예: "PRD1+A0 W ETCH CLN CD - WAFER" = 제품 + 스텝 + 계측 파라미터 + 계측 단위
METRO_STEP_NAMES: dict[str, str] = {
    "CMP": "W CMP POL", "PHOTO": "M1 PHOTO OVL", "ETCH": "W ETCH CLN", "METAL": "M1 METAL DEP", "CLEAN": "W POST CLN",
}

# 팝업 범례 기준 = 사전공정 이력 (config.color_by에는 이것 + 변경 전/후 phase)
LEGEND_COLUMNS = ["pre_eqp", "pre_rcp", "pre_chamber"]

ITEMS = [
    SourceColumn("pub_no", "str", pattern="PUB-{:05d}"),
    SourceColumn("change_date", "datetime"),
    SourceColumn("pre_process", "category", choices=PRE_PROCESSES),
    SourceColumn("affected_process", "category", choices=AFFECTED_PROCESSES),
    SourceColumn("comment", "str", nullable=True),
    # 변경이 일어난 사전공정 장비·RCP·Chamber (팝업에서 강조, 판정 근거)
    SourceColumn("change_eqp", "category", choices=PRE_EQPS),
    SourceColumn("change_rcp", "category", choices=PRE_RCPS),
    SourceColumn("change_chamber", "category", choices=PRE_CHAMBERS),
]

DETAIL = [
    SourceColumn("lot", "str", pattern="L{:05d}"),
    SourceColumn("wafer", "int", low=1, high=26),
    SourceColumn("metro_step", "str"),  # 계측 스텝 이름 (예: PRD1+A0 W ETCH CLN CD - WAFER)
    SourceColumn("item", "category", choices=sorted({i for v in METRO_ITEMS.values() for i, _ in v})),
    SourceColumn("measured_at", "datetime"),
    SourceColumn("value", "float", nullable=True, low=0, high=100),
    SourceColumn("pre_eqp", "category", choices=PRE_EQPS),
    SourceColumn("pre_rcp", "category", choices=PRE_RCPS),
    SourceColumn("pre_chamber", "category", choices=PRE_CHAMBERS),
]

# 리스트 자동판정용: 기간 안 변경점들의 계측값 (DETAIL + pub_no)
AUTO_DATA = [SourceColumn("pub_no", "str", pattern="PUB-{:05d}"), *DETAIL]

# 자동판정 Spec 검사: 계측 스텝 × 파라미터별 Spec (한쪽만 있어도 된다)
SPEC = [
    SourceColumn("metro_step", "str"),
    SourceColumn("item", "category", choices=sorted({i for v in METRO_ITEMS.values() for i, _ in v})),
    SourceColumn("lsl", "float", nullable=True),
    SourceColumn("usl", "float", nullable=True),
    SourceColumn("target", "float", nullable=True),
]

# Defect 검사: Wafer × 유형(class)별 개수. 실제 유형 이름으로 교체한다.
DEFECT_CLASSES = ["PARTICLE", "SCRATCH", "RESIDUE", "PATTERN", "VOID"]

DEFECT = [
    SourceColumn("lot", "str", pattern="L{:05d}"),
    SourceColumn("wafer", "int", low=1, high=26),
    SourceColumn("inspect_step", "str"),  # Defect 검사 스텝 이름
    SourceColumn("defect_class", "category", choices=DEFECT_CLASSES),
    SourceColumn("inspected_at", "datetime"),
    SourceColumn("count", "int", low=0, high=50),
    SourceColumn("pre_eqp", "category", choices=PRE_EQPS),
    SourceColumn("pre_rcp", "category", choices=PRE_RCPS),
    SourceColumn("pre_chamber", "category", choices=PRE_CHAMBERS),
]

# 리스트 자동판정용: 기간 안 변경점들의 Defect (DEFECT + pub_no)
DEFECT_AUTO = [SourceColumn("pub_no", "str", pattern="PUB-{:05d}"), *DEFECT]

# 수율: 사전공정(변경이 일어난 공정)별 수율이 나오기까지 걸리는 일수
YIELD_LAG = [
    SourceColumn("process", "category", choices=PRE_PROCESSES),
    SourceColumn("lag_days", "int", low=1, high=120),
]

# 수율 요약: 변경점 1건, 변경 전후 WINDOW_DAYS 안에 사전공정을 통과한 Wafer × Bin.
# Die 원본은 StarRocks에서 GROUP BY로 줄여서 가져온다 (wafer 정보는 Bin 행마다 반복).
YIELD_BINS = ["BIN 3", "BIN 5", "BIN 7", "BIN 9", "BIN 12", "BIN 15"]  # 불량 Bin (Pass Bin 제외). 실제 이름으로 교체
YIELD = [
    SourceColumn("lot", "str", pattern="L{:05d}"),
    SourceColumn("wafer", "int", low=1, high=26),
    SourceColumn("passed_at", "datetime"),  # 사전공정 통과 시각 (변경 전/후를 이것으로 나눈다)
    SourceColumn("pre_eqp", "category", choices=PRE_EQPS),
    SourceColumn("pre_rcp", "category", choices=PRE_RCPS),
    SourceColumn("pre_chamber", "category", choices=PRE_CHAMBERS),
    SourceColumn("total_die", "int", nullable=True, low=1, high=5000),  # NULL = 수율이 아직 없는 Wafer
    SourceColumn("good_die", "int", nullable=True, low=0, high=5000),
    SourceColumn("bin", "category", choices=YIELD_BINS),
    SourceColumn("bin_count", "int", nullable=True, low=0, high=5000),
]
