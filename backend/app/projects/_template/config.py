# 템플릿: make new-project name=xxx 로 복사해서 쓴다. __project__ / __Project Name__ 이 자동 치환된다.
"""__Project Name__ 프로젝트 선언 (예시). 실제 값은 기존 앱 분석 결과에 맞춰 수정한다."""

from app.core.project import Filter, Job, Project
from app.core.schemas import ColumnSpec, ResultCodeSpec

project = Project(
    code="__project__",
    name="__Project Name__",
    category="수율",
    refresh_mode="daily",
    target_key_fields=["lot", "wafer"],
    columns=[
        ColumnSpec(name="lot", label="LOT"),
        ColumnSpec(name="wafer", label="WF", kind="number"),
        ColumnSpec(name="product", label="제품"),
        ColumnSpec(name="eqp", label="장비"),
        ColumnSpec(name="recipe", label="레시피"),
        ColumnSpec(name="yield_pct", label="수율(%)", kind="number", digits=2),
        ColumnSpec(name="fail_die", label="불량 Die", kind="number"),
        ColumnSpec(name="measured_at", label="측정일시", kind="date"),
    ],
    filters=[
        Filter("period", "기간", "date_range", server=True, default_days=60),
        Filter("product", "제품", "multi_select"),
        Filter("eqp", "장비", "multi_select"),
        Filter("recipe", "레시피", "multi_select"),
    ],
    color_by=["eqp", "recipe", "chamber"],
    default_color_by="eqp",
    # 판정 색: 디자인 시스템 v2 권장 값 (docs/decisions/design-system-v2.md 9절 질문 5, 10절 표).
    # 채도를 낮춘 톤으로 시스템 상태 색(완료·오류·경고)과 구분된다. 화면에는 항상 글자(label)와 함께 나온다.
    result_codes=[
        ResultCodeSpec(code="PASS", label="정상", color="#2f6b45", color_dark="#8cc49c"),
        ResultCodeSpec(code="FAIL", label="불량", color="#8e2a44", color_dark="#d97fb0"),
        ResultCodeSpec(code="HOLD", label="보류", color="#5d5394", color_dark="#ada4e0"),
    ],
    jobs=[
        Job(name="daily_summary", cron="0 7 * * *", func="service:build_daily_summary",
            ready_check="service:source_ready", ready_wait_until="09:00"),
    ],
)
