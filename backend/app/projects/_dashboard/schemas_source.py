# 템플릿: make new-project name=xxx kind=dashboard 로 복사해서 쓴다. __project__ / __Project Name__ 이 자동 치환된다.
"""원본 컬럼 정의 — 이 프로젝트에서 가장 먼저 고치는 파일.

대시보드 데이터는 '일자 × 묶음 기준(장비 등) × 지표 → 값' 한 가지 모양(long 형식)으로 받는다.
여기 정의를 바꾸면 KPI·그래프·요약표(service), 가짜 데이터(fakes), 테스트가 따라온다.
기존(임시) 웹에서 내려받은 샘플 CSV가 있으면 초안을 자동으로 만들 수 있다:
    make infer-schema file=샘플.csv args="--date 일자 --dims 설비 --metric-cols 비용,수량"
지금 값은 화면 확인용 예시다. 실제 컬럼으로 바꾼 뒤 queries/data.sql 도 같이 고친다.
"""

from app.core.source_schema import SourceColumn

EQPS = [f"EQ{i:02d}" for i in range(1, 7)]  # 가짜 데이터용 값 목록 (실제 장비명을 넣지 않는다)

DATE_COLUMN = "date"  # 일자 (기간 필터·추이 x축)
DIMENSIONS = ["eqp"]  # 묶음 기준. 첫 번째가 그래프 범례·요약표의 행
DIGITS = 1  # 화면 숫자 소수 자리

# (지표 이름, 단위, 묶는 방법) — 묶는 방법: "sum"(합계: 비용, 건수) | "mean"(평균: 비율, 점수)
METRICS: list[tuple[str, str, str]] = [
    ("METRIC_A", "", "sum"),
    ("METRIC_B", "%", "mean"),
]

# queries/data.sql 결과
DATA = [
    SourceColumn("date", "date"),
    SourceColumn("eqp", "category", choices=EQPS),
    SourceColumn("metric", "category", choices=[m for m, _, _ in METRICS]),
    SourceColumn("value", "float", nullable=True, low=0, high=100),
]

# 화면 이름
LABELS = {
    "date": "일자",
    "eqp": "장비",
}
