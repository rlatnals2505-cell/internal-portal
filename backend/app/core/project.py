"""프로젝트 선언과 자동 등록.

각 프로젝트는 app/projects/<name>/config.py에 `project = Project(...)`를 두고 service.py에 아래 함수를 구현한다.
- kind="judgment"(판정형, 기본): list_items / item_detail / judgment_evidence → 판정 대상 리스트·팝업·판정
- kind="dashboard"(대시보드형, 판정 없음): load_data / build_dashboard → 지표 KPI·그래프·요약표
판정형은 stages로 판정 단계를 더 둘 수 있다(예: 변경점 Inline 판정 + 수율 판정). 기본 단계는 Project 자체(DEFAULT_STAGE)이고,
단계 코드는 ProjectContext.stage로 넘어간다.
선택 함수 finalize_rows(rows, stage)는 단계별 판정을 붙인 뒤 행을 보탠다(최종 상태 등).
앱이 시작하면 discover_projects()가 이를 찾아 표준 API·배치에 연결한다.
"""

import importlib
import logging
import pkgutil
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from types import ModuleType
from typing import Any, Literal

import pandas as pd

from app.core.schemas import ColumnSpec, Dashboard, FilterSpec, ItemDetail, ResultCodeSpec

log = logging.getLogger("app.project")

ProjectKind = Literal["judgment", "dashboard"]
DEFAULT_STAGE = "main"  # stages가 없는 프로젝트와 기본 단계의 코드
REQUIRED_FUNCS: dict[str, tuple[str, ...]] = {
    "judgment": ("list_items", "item_detail", "judgment_evidence"),
    "dashboard": ("load_data", "build_dashboard"),
}


@dataclass(frozen=True)
class Filter:
    name: str
    label: str
    kind: Literal["date_range", "multi_select", "select", "text"]
    server: bool = False
    default_days: int | None = None  # date_range 기본 기간
    default: Any = None

    def spec(self) -> FilterSpec:
        default = {"days": self.default_days} if self.default_days else self.default
        return FilterSpec(name=self.name, label=self.label, kind=self.kind, server=self.server, default=default)


@dataclass(frozen=True)
class Job:
    name: str
    cron: str  # KST 기준 5필드 cron
    func: str  # "service:build_daily_summary" 형식 (프로젝트 패키지 기준)
    ready_check: str | None = None  # 원본 데이터 준비 확인 함수
    ready_wait_until: str = "09:00"
    ready_poll_min: int = 15
    timeout_min: int = 30
    retries: int = 2
    retry_delay_min: int = 10


@dataclass(frozen=True)
class Stage:
    """판정형 프로젝트의 추가 판정 단계. 같은 대상(예: PUB No)을 단계마다 따로 판정한다.

    판정 키는 기본 단계 키에 key_extra를 붙인다: {"stage": "YIELD"} → "PUB_NO=..|STAGE=YIELD".
    그래서 기본 단계의 기존 판정 키는 바뀌지 않고, 단계끼리 판정이 섞이지 않는다.
    filters·color_by 등을 비워 두면 프로젝트 값을 쓴다. 판정 코드와 권한은 프로젝트와 같다.
    """

    code: str
    label: str
    columns: list[ColumnSpec]
    key_extra: dict[str, str]
    filters: "list[Filter] | None" = None
    color_by: list[str] | None = None
    color_by_labels: dict[str, str] | None = None
    default_color_by: str | None = None

    def __post_init__(self) -> None:
        if not self.key_extra:
            raise ValueError(f"단계 {self.code}: 판정 키를 구분할 key_extra가 필요합니다.")


@dataclass(frozen=True)
class Project:
    code: str
    name: str
    category: str
    refresh_mode: Literal["realtime", "daily"]
    kind: ProjectKind = "judgment"
    target_key_fields: list[str] = field(default_factory=list)  # 판정형만
    columns: list[ColumnSpec] = field(default_factory=list)  # 판정형만 (리스트 컬럼)
    filters: list[Filter] = field(default_factory=list)
    color_by: list[str] = field(default_factory=list)
    color_by_labels: dict[str, str] = field(default_factory=dict)  # 범례 기준 표시 이름 (없으면 컬럼 label 또는 이름)
    default_color_by: str = ""
    result_codes: list[ResultCodeSpec] = field(default_factory=list)
    cache_ttl_sec: int | None = None  # realtime 프로젝트 캐시 시간
    jobs: list[Job] = field(default_factory=list)
    allow_partial: bool = False  # 여러 출처 중 일부 실패 시 부분 표시 허용
    stages: list[Stage] = field(default_factory=list)  # 판정형만: 추가 판정 단계 (기본 단계는 이 Project 자체)
    default_stage_label: str = "판정 대상"  # stages가 있을 때 기본 단계 이름
    auto_judge_focus: bool = False  # 팝업을 '자동판정 Fail만 보기'로 열지 (개인 설정이 없을 때의 기본값)

    def __post_init__(self) -> None:
        if self.kind == "judgment" and not (self.target_key_fields and self.columns and self.result_codes):
            raise ValueError(f"{self.code}: 판정형 프로젝트는 target_key_fields, columns, result_codes가 필요합니다.")
        if self.kind == "dashboard" and (self.result_codes or self.target_key_fields):
            raise ValueError(f"{self.code}: 대시보드형은 판정이 없으므로 result_codes, target_key_fields를 두지 않습니다.")
        codes = [st.code for st in self.stages]
        if DEFAULT_STAGE in codes or len(set(codes)) != len(codes):
            raise ValueError(f"{self.code}: 단계 코드가 중복되었거나 예약어({DEFAULT_STAGE})입니다.")

    def stage(self, code: str | None) -> "Stage | None":
        """단계 코드 → Stage. 기본 단계(None, '', DEFAULT_STAGE)는 None. 없는 코드는 KeyError"""
        if not code or code == DEFAULT_STAGE:
            return None
        for st in self.stages:
            if st.code == code:
                return st
        raise KeyError(code)

    def stage_view(self, code: str | None) -> "Project":
        """그 단계의 컬럼·필터·범례 기준으로 바꾼 Project (기본 단계는 자신). 목록·엑셀·필터가 이것을 쓴다."""
        st = self.stage(code)
        if st is None:
            return self
        return replace(
            self, columns=st.columns, filters=st.filters if st.filters is not None else self.filters,
            color_by=st.color_by if st.color_by is not None else self.color_by,
            color_by_labels=st.color_by_labels if st.color_by_labels is not None else self.color_by_labels,
            default_color_by=st.default_color_by if st.default_color_by is not None else self.default_color_by,
        )

    def stage_key(self, row: dict[str, Any], code: str | None) -> str:
        """행 → 그 단계의 판정 키"""
        from app.core.target_key import make_target_key

        st = self.stage(code)
        if st is None:
            return make_target_key(row, self.target_key_fields)
        return make_target_key({**row, **st.key_extra}, [*self.target_key_fields, *st.key_extra])

    def stage_of_key(self, key: str) -> str:
        """판정 키 → 단계 코드 (key_extra가 모두 들어 있는 단계, 없으면 기본 단계)"""
        from app.core.target_key import parse_target_key

        attrs = parse_target_key(key)
        for st in self.stages:
            if all(attrs.get(k.lower()) == str(v).strip().upper() for k, v in st.key_extra.items()):
                return st.code
        return DEFAULT_STAGE


@dataclass
class ProjectContext:
    """프로젝트 함수에 넘기는 실행 문맥. 커넥터와 사용자 정보를 담는다."""

    project: Project
    connectors: Any  # app.connectors.Connectors
    user_emp_no: str | None = None
    force_refresh: bool = False
    stage: str = DEFAULT_STAGE  # 판정 단계 (stages가 있는 프로젝트만 의미 있음)


ListItems = Callable[[ProjectContext, dict[str, Any]], Awaitable[pd.DataFrame]]
ItemDetailFn = Callable[[ProjectContext, str], Awaitable[ItemDetail]]
EvidenceFn = Callable[[ItemDetail], dict[str, Any]]
LoadDataFn = Callable[[ProjectContext, dict[str, Any]], Awaitable[pd.DataFrame]]
BuildDashboardFn = Callable[[pd.DataFrame, dict[str, Any]], Dashboard]


@dataclass
class ProjectModule:
    project: Project
    package: str
    service: ModuleType
    # 판정형
    list_items: ListItems | None = None
    item_detail: ItemDetailFn | None = None
    judgment_evidence: EvidenceFn | None = None
    # 대시보드형: load_data 결과(DataFrame)를 캐시하고, build_dashboard가 화면 응답을 만든다
    load_data: LoadDataFn | None = None
    build_dashboard: BuildDashboardFn | None = None
    # 판정형 선택: 단계별 판정을 붙인 뒤 행을 보탠다 (각 행에 stage_judgments: {단계 코드: 판정 dict 또는 None})
    finalize_rows: Callable[[list[dict[str, Any]], str], None] | None = None

    def resolve(self, ref: str) -> Callable[..., Any]:
        mod_name, _, fn_name = ref.partition(":")
        module = importlib.import_module(f"{self.package}.{mod_name}")
        return getattr(module, fn_name)


_REGISTRY: dict[str, ProjectModule] = {}


def discover_projects(package: str = "app.projects") -> dict[str, ProjectModule]:
    """app/projects/* 중 '_'로 시작하지 않는 패키지를 등록한다."""
    if _REGISTRY:
        return _REGISTRY
    pkg = importlib.import_module(package)
    for info in pkgutil.iter_modules(pkg.__path__):
        if info.name.startswith("_") or not info.ispkg:
            continue
        full = f"{package}.{info.name}"
        config = importlib.import_module(f"{full}.config")
        service = importlib.import_module(f"{full}.service")
        project: Project = config.project
        if project.code in _REGISTRY:
            raise RuntimeError(f"프로젝트 코드 중복: {project.code}")
        funcs = REQUIRED_FUNCS[project.kind]
        for fn in funcs:
            if not hasattr(service, fn):
                raise RuntimeError(f"{full}.service에 {fn}이 없습니다 ({project.kind} 프로젝트).")
        _REGISTRY[project.code] = ProjectModule(
            project=project, package=full, service=service, **{fn: getattr(service, fn) for fn in funcs},
            finalize_rows=getattr(service, "finalize_rows", None),
        )
        log.info("project registered", extra={"fields": {"project_code": project.code}})
    return _REGISTRY


def get_project(code: str, kind: ProjectKind | None = None) -> ProjectModule:
    """kind를 주면 그 종류만 찾는다 (예: 대시보드형 프로젝트에 판정 API를 부르면 NOT_FOUND)."""
    from app.core.errors import AppError, ErrorCode

    registry = discover_projects()
    if code not in registry:
        raise AppError(ErrorCode.NOT_FOUND, f"프로젝트를 찾을 수 없습니다: {code}")
    if kind and registry[code].project.kind != kind:
        label = "판정" if kind == "judgment" else "대시보드"
        raise AppError(ErrorCode.NOT_FOUND, f"{code} 프로젝트에는 {label} 화면이 없습니다.")
    return registry[code]
