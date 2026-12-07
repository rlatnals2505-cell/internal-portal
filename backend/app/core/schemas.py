"""API 응답·요청 모델. 이 모델에서 OpenAPI 스펙이 나오고, 프론트 타입이 자동 생성된다 (orval)."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

Role = Literal["viewer", "judge", "manager"]
ProjectKind = Literal["judgment", "dashboard"]  # 판정형(리스트·팝업·판정) | 대시보드형(조회만)


class Me(BaseModel):
    emp_no: str
    name: str
    dept: str | None = None
    is_admin: bool
    roles: dict[str, Role]  # 프로젝트 코드 -> 역할


class ProjectSummary(BaseModel):
    code: str
    name: str
    category: str | None
    refresh_mode: Literal["realtime", "daily"]
    kind: ProjectKind = "judgment"
    role: Role | None  # None이면 권한 없음 (권한 요청 가능)
    data_as_of: datetime | None = None
    unjudged: int | None = None  # 판정형만


class FilterSpec(BaseModel):
    name: str
    label: str
    kind: Literal["date_range", "multi_select", "select", "text"]
    server: bool  # True: 조회 필터(서버 재조회), False: 좁히기 필터(브라우저)
    default: Any = None


class ResultCodeSpec(BaseModel):
    code: str
    label: str
    color: str | None = None
    color_dark: str | None = None


class ColumnSpec(BaseModel):
    name: str
    label: str
    kind: Literal["text", "number", "date", "status"] = "text"
    digits: int | None = None  # 숫자 소수점 자리
    exportable: bool = True  # False면 엑셀 내보내기에서 뺀다 (화면에는 보인다)


class StageSpec(BaseModel):
    """판정 단계 하나 (예: 변경점 수율 판정). 비어 있는 값은 프로젝트 값을 쓴다."""

    code: str
    label: str
    key_extra: dict[str, str]  # 판정 키에 붙는 값 (예: {"stage": "YIELD"} → PUB_NO=..|STAGE=YIELD)
    columns: list[ColumnSpec]
    filters: list[FilterSpec]
    color_by: list[str]
    color_by_labels: dict[str, str] = Field(default_factory=dict)
    default_color_by: str


class ProjectMeta(BaseModel):
    code: str
    name: str
    refresh_mode: Literal["realtime", "daily"]
    kind: ProjectKind = "judgment"
    target_key_fields: list[str]
    filters: list[FilterSpec]
    columns: list[ColumnSpec]
    color_by: list[str]
    color_by_labels: dict[str, str] = Field(default_factory=dict)  # 범례 기준 표시 이름
    default_color_by: str
    result_codes: list[ResultCodeSpec]
    auto_judge_focus: bool = False  # 팝업 '자동판정 Fail만 보기' 기본값 (개인 설정이 없을 때)
    stages: list[StageSpec] = Field(default_factory=list)  # 추가 판정 단계 (없으면 단계 구분 없음)
    default_stage_label: str = "판정 대상"


class JudgmentState(BaseModel):
    result_code: str
    comment: str | None = None
    judged_by_name: str
    judged_at: datetime
    version: int


class ItemsSummary(BaseModel):
    total: int
    unjudged: int
    by_code: dict[str, int]


class ItemsResponse(BaseModel):
    data_as_of: datetime | None
    rows: list[dict[str, Any]]  # 각 행에 target_key, judgment(JudgmentState | None) 포함
    summary: ItemsSummary


class ChartSpec(BaseModel):
    """그래프 하나. kind=figure면 백엔드가 완성한 Plotly figure, 그 외는 프론트가 trace를 만든다."""

    id: str
    title: str
    subtitle: str | None = None  # 제목 아래 작은 글씨 (예: 계측 스텝 이름)
    kind: Literal["scatter", "box", "line", "bar", "stats", "figure"]  # stats: 통계 요약표 (x 구간 × 범례 기준별 N·평균·σ)
    group: str | None = None  # 팝업 안 그룹 (예: 전기적 특성)
    row: str | None = None  # 같은 row 값의 그래프는 팝업에서 한 줄에 나란히 (예: 스캐터 + 박스). 없으면 격자 배치
    x: str | None = None  # data의 컬럼 이름
    y: str | None = None
    x_label: str | None = None
    y_label: str | None = None
    data_ref: str | None = None  # ItemDetail.datasets의 키 (여러 그래프가 같은 데이터 공유)
    figure: dict[str, Any] | None = None


AutoResult = Literal["PASS", "FAIL", "NA", "PENDING"]  # NA: 데이터 부족, PENDING: 수집 중


class AutoCheck(BaseModel):
    """자동판정 검사 하나 (예: 평균 이동). value·threshold는 화면에 그대로 보일 글자."""

    name: str
    label: str
    result: AutoResult
    value: str | None = None
    threshold: str | None = None


class AutoJudgmentRow(BaseModel):
    """팝업 한 줄(ChartSpec.row와 같은 키)의 자동판정"""

    row: str
    title: str
    step: str | None = None
    result: AutoResult
    checks: list[AutoCheck] = Field(default_factory=list)
    metrics: dict[str, Any] = Field(default_factory=dict)  # 검사별 숫자 (판정 근거용)


class AutoJudgment(BaseModel):
    """최종판정을 돕는 자동판정. 최종판정이 아니므로 result_codes 색을 쓰지 않는다."""

    result: AutoResult
    label: str
    note: str | None = None  # 예: 데이터 수집 중 안내
    fail_count: int = 0
    total: int = 0
    rows: list[AutoJudgmentRow] = Field(default_factory=list)


class ItemDetail(BaseModel):
    target_key: str
    attrs: dict[str, Any]
    data_as_of: datetime | None
    fields: dict[str, Any] = Field(default_factory=dict)  # 팝업 헤더·요약에 보일 값
    datasets: dict[str, dict[str, list[Any]]] = Field(default_factory=dict)  # 컬럼 단위 데이터
    charts: list[ChartSpec] = Field(default_factory=list)
    auto_judgment: AutoJudgment | None = None  # 자동판정이 있는 프로젝트만
    judgment: JudgmentState | None = None
    version: int = 0  # 현재 판정 버전 (판정 없으면 0)


class Kpi(BaseModel):
    """대시보드 맨 위 숫자 하나. delta는 비교 기간 대비 변화량 (색이 아니라 ▲▼ 기호로 표시)."""

    label: str
    value: float | None
    unit: str = ""
    digits: int = 1
    delta: float | None = None
    delta_label: str | None = None  # 예: "전일 대비"
    hint: str | None = None  # 예: "기준일 12-05"


class DashboardTable(BaseModel):
    id: str
    title: str
    columns: list[ColumnSpec]
    rows: list[dict[str, Any]]


class Dashboard(BaseModel):
    """대시보드형 프로젝트 화면: KPI 한 줄 → 그래프(ChartSpec, 컬럼 단위 datasets) → 요약표."""

    data_as_of: datetime | None
    kpis: list[Kpi] = Field(default_factory=list)
    charts: list[ChartSpec] = Field(default_factory=list)
    datasets: dict[str, dict[str, list[Any]]] = Field(default_factory=dict)
    tables: list[DashboardTable] = Field(default_factory=list)


class SaveJudgmentIn(BaseModel):
    key: str
    result_code: str
    comment: str | None = Field(default=None, max_length=2000)
    result_detail: dict[str, Any] | None = None
    expected_version: int = Field(ge=0)  # 팝업을 열 때 받은 version
    query_context: dict[str, Any] | None = None  # 판정 당시 화면 조회 조건 (evidence에 저장)


class HistoryEvent(BaseModel):
    action: Literal["create", "update", "revoke"]
    result_code: str | None
    comment: str | None
    judged_by_name: str
    judged_at: datetime
    version: int
    evidence: dict[str, Any] | None = None


class JudgmentLogRow(BaseModel):
    """판정 이력 목록 한 줄 (GET /api/projects/{code}/judgments). stage = 판정 단계 코드 (기본 단계는 "main")"""

    target_key: str
    attrs: dict[str, Any]
    stage: str
    action: Literal["create", "update", "revoke"]
    result_code: str | None
    comment: str | None
    judged_by_name: str
    judged_at: datetime
    version: int


class AccessRequestIn(BaseModel):
    requested_role: Literal["viewer", "judge"]
    reason: str | None = Field(default=None, max_length=500)


class ClientErrorIn(BaseModel):
    message: str = Field(max_length=2000)
    stack: str | None = Field(default=None, max_length=8000)
    url: str | None = None
    project: str | None = None


class OkResponse(BaseModel):
    ok: bool = True
