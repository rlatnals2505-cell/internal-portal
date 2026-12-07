"""표준 API. 프로젝트는 service.py 함수만 구현하고, 이 라우터가 권한·캐시·판정·에러 처리를 감싼다."""

import json
import logging
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal

import pandas as pd
from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.connectors import get_connectors
from app.core.auth import AuthUser, current_user, require_project_role
from app.core.cache import cached_frame, make_key
from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.core.export import (
    KST,
    MAX_ROWS,
    XLSX_MEDIA_TYPE,
    ExportContext,
    build_history_workbook,
    build_workbook,
    check_limit,
    content_disposition,
    file_name,
    filter_rows,
    parse_query,
    sort_rows,
)
from app.core.judgment import save_judgment, to_state
from app.core.models import AccessRequest, AuditLog, BatchRequest, Project, ProjectMember, User
from app.core.project import DEFAULT_STAGE, ProjectContext, discover_projects, get_project
from app.core.schemas import (
    AccessRequestIn,
    ClientErrorIn,
    Dashboard,
    HistoryEvent,
    ItemDetail,
    ItemsResponse,
    ItemsSummary,
    JudgmentLogRow,
    JudgmentState,
    Me,
    OkResponse,
    ProjectMeta,
    ProjectSummary,
    SaveJudgmentIn,
    StageSpec,
)
from app.repositories.base import LogQuery
from app.repositories.postgres import PgJudgmentRepo, PgPreferenceRepo

router = APIRouter(prefix="/api", tags=["api"])
log = logging.getLogger("app.api")

_DATA_AS_OF_COL = "__data_as_of"


def _ctx(module, user: AuthUser, force: bool = False, stage: str = DEFAULT_STAGE) -> ProjectContext:
    return ProjectContext(project=module.project.stage_view(stage), connectors=get_connectors(),
                          user_emp_no=user.emp_no, force_refresh=force, stage=stage)


def _stage(module, request: Request) -> str:
    """?stage= → 단계 코드 (없으면 기본 단계). 프로젝트에 없는 단계는 NOT_FOUND"""
    code = request.query_params.get("stage") or DEFAULT_STAGE
    try:
        module.project.stage(code)
    except KeyError:
        raise AppError(ErrorCode.NOT_FOUND, f"판정 단계를 찾을 수 없습니다: {code}") from None
    return code


def _key_stage(module, key: str) -> str:
    try:
        return module.project.stage_of_key(key)
    except ValueError as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, "잘못된 항목 키입니다.") from exc


def _records(df: pd.DataFrame) -> list[dict[str, Any]]:
    return json.loads(df.to_json(orient="records", date_format="iso", force_ascii=False))


# ---------------------------------------------------------------- 공통
@router.get("/health", tags=["public"])
async def health() -> dict[str, Any]:
    """인증 없음 (tests/test_permissions.py 허용 목록). 커넥터 상세 상태는 관리자 API에서."""
    return {"ok": True, "env": get_settings().env, "ts": datetime.now(UTC).isoformat()}


@router.get("/me", response_model=Me)
async def me(user: AuthUser = Depends(current_user)) -> Me:
    return Me(emp_no=user.emp_no, name=user.name, dept=user.dept, is_admin=user.is_admin, roles=user.roles)


@router.get("/projects", response_model=list[ProjectSummary])
async def list_projects(user: AuthUser = Depends(current_user)) -> list[ProjectSummary]:
    """모든 활성 프로젝트. 권한 없는 프로젝트도 role=None으로 보여 권한 요청이 가능하게 한다."""
    out = []
    for code, m in discover_projects().items():
        p = m.project
        # TODO: 홈 카드용 data_as_of / unjudged는 배치 결과·캐시에서 가볍게 계산해 채운다
        out.append(ProjectSummary(code=code, name=p.name, category=p.category, refresh_mode=p.refresh_mode,
                                  kind=p.kind, role=user.role_in(code)))
    return out


@router.get("/projects/{code}/meta", response_model=ProjectMeta)
async def project_meta(code: str, user: AuthUser = Depends(require_project_role("viewer"))) -> ProjectMeta:
    p = get_project(code).project
    stages = [StageSpec(code=st.code, label=st.label, key_extra=st.key_extra, columns=v.columns,
                        filters=[f.spec() for f in v.filters], color_by=v.color_by,
                        color_by_labels=v.color_by_labels, default_color_by=v.default_color_by)
              for st in p.stages for v in [p.stage_view(st.code)]]
    return ProjectMeta(
        code=p.code, name=p.name, refresh_mode=p.refresh_mode, kind=p.kind, target_key_fields=p.target_key_fields,
        filters=[f.spec() for f in p.filters], columns=p.columns, color_by=p.color_by,
        color_by_labels=p.color_by_labels, default_color_by=p.default_color_by, result_codes=p.result_codes,
        auto_judge_focus=p.auto_judge_focus, stages=stages, default_stage_label=p.default_stage_label,
    )


def _server_filters(module, request: Request, stage: str = DEFAULT_STAGE) -> dict[str, str]:
    """조회 필터(server=True)만 서버로 받는다. 이름은 프로젝트(단계) config의 Filter.name (date_range는 from/to)"""
    allowed: set[str] = set()
    for f in module.project.stage_view(stage).filters:
        if f.server:
            allowed |= {"from", "to"} if f.kind == "date_range" else {f.name}
    return {k: v for k, v in request.query_params.items() if k in allowed}


# ---------------------------------------------------------------- 대시보드형
@router.get("/projects/{code}/dashboard", response_model=Dashboard)
async def dashboard(
    code: str,
    request: Request,
    refresh: bool = False,
    user: AuthUser = Depends(require_project_role("viewer")),
) -> Dashboard:
    """대시보드형 프로젝트 화면 데이터. 원본 조회(load_data)만 캐시하고 화면 구성(build_dashboard)은 매번 한다."""
    module = get_project(code, "dashboard")
    p = module.project
    filters = _server_filters(module, request)
    assert module.load_data is not None and module.build_dashboard is not None

    async def fetch() -> pd.DataFrame:
        df = await module.load_data(_ctx(module, user, refresh), filters)  # type: ignore[misc]
        df = df.copy()
        df[_DATA_AS_OF_COL] = df.attrs.get("data_as_of")
        return df

    ttl = p.cache_ttl_sec or (3600 if p.refresh_mode == "daily" else 300)
    df = await cached_frame(make_key(code, "dashboard", filters), ttl, fetch, project_code=code, force=refresh)
    data_as_of = df[_DATA_AS_OF_COL].iloc[0] if len(df) else None
    df = df.drop(columns=[_DATA_AS_OF_COL])
    out = module.build_dashboard(df, filters)
    if out.data_as_of is None and data_as_of is not None:
        out.data_as_of = pd.to_datetime(data_as_of).to_pydatetime()
    return out


# ---------------------------------------------------------------- 판정형: 리스트·상세
@router.get("/projects/{code}/items", response_model=ItemsResponse)
async def list_items(
    code: str,
    request: Request,
    refresh: bool = False,
    user: AuthUser = Depends(require_project_role("viewer")),
    s: AsyncSession = Depends(get_session),
) -> ItemsResponse:
    data_as_of, rows = await _item_rows(code, request, user, s, refresh)
    by_code: dict[str, int] = {}
    for row in rows:
        if row["judgment"]:
            rc = row["judgment"]["result_code"]
            by_code[rc] = by_code.get(rc, 0) + 1
    summary = ItemsSummary(total=len(rows), unjudged=sum(1 for r in rows if r["judgment"] is None), by_code=by_code)
    return ItemsResponse(data_as_of=data_as_of, rows=rows, summary=summary)


@router.get("/projects/{code}/items/export", response_class=Response,
            responses={200: {"content": {XLSX_MEDIA_TYPE: {}}, "description": "엑셀 파일"}})
async def export_items(
    code: str,
    request: Request,
    user: AuthUser = Depends(require_project_role("viewer")),
    s: AsyncSession = Depends(get_session),
) -> Response:
    """판정 대상 목록 엑셀. 목록 API와 같은 행에 화면과 같은 좁히기·검색·정렬을 적용한다.
    파일 응답이라 Pydantic 응답 모델 규칙의 예외다 (docs/decisions/excel-export-decision.md 3.1)."""
    module = get_project(code, "judgment")
    stage = _stage(module, request)
    view = module.project.stage_view(stage)
    query = parse_query(view, request.query_params)
    _, rows = await _item_rows(code, request, user, s)
    rows = sort_rows(filter_rows(rows, query), query)
    check_limit(len(rows))

    filters = _server_filters(module, request, stage)
    now = datetime.now(UTC)
    ctx = ExportContext(project=view, kind="items", user_name=user.name, user_emp_no=user.emp_no,
                        server_filters=filters, now=now)
    content = build_workbook(rows, query, ctx)
    s.add(AuditLog(actor_id=user.id, action="export_items", target={"project": code},
                   detail={"filters": {**filters, **query.describe()}, "columns": query.columns, "rows": len(rows)}))
    await s.commit()
    name = file_name(module.project.name, "items", now)
    return Response(content=content, media_type=XLSX_MEDIA_TYPE,
                    headers={"Content-Disposition": content_disposition(name), "Cache-Control": "no-store"})


async def _item_rows(code: str, request: Request, user: AuthUser, s: AsyncSession,
                     refresh: bool = False) -> tuple[datetime | None, list[dict[str, Any]]]:
    """목록 API와 엑셀 내보내기가 같이 쓰는 행 조회: 서버 필터 → 캐시 → target_key → 현재 판정"""
    module = get_project(code, "judgment")
    p = module.project
    stage = _stage(module, request)
    filters = _server_filters(module, request, stage)
    assert module.list_items is not None

    async def fetch() -> pd.DataFrame:
        df = await module.list_items(_ctx(module, user, refresh, stage), filters)  # type: ignore[misc]
        df = df.copy()
        df[_DATA_AS_OF_COL] = df.attrs.get("data_as_of")
        return df

    ttl = p.cache_ttl_sec or (3600 if p.refresh_mode == "daily" else 300)
    # 기본 단계는 예전과 같은 캐시 키 (단계가 없는 프로젝트에 영향 없음)
    cache_key = make_key(code, "items", filters) if stage == DEFAULT_STAGE else make_key(code, "items", stage, filters)
    df = await cached_frame(cache_key, ttl, fetch, project_code=code, force=refresh)
    data_as_of = df[_DATA_AS_OF_COL].iloc[0] if len(df) else None
    df = df.drop(columns=[_DATA_AS_OF_COL])
    records = df[p.target_key_fields].to_dict("records")
    df["target_key"] = [p.stage_key(r, stage) for r in records]

    judgments = await PgJudgmentRepo(s).get_current(code)

    def state(key: str) -> dict[str, Any] | None:
        rec = judgments.get(key)
        return to_state(rec).model_dump(mode="json") if rec else None

    rows = _records(df)
    all_stages = [DEFAULT_STAGE, *(st.code for st in p.stages)]
    for row, rec in zip(rows, records, strict=True):
        row["judgment"] = state(row["target_key"])
        if p.stages:  # 같은 대상의 단계별 판정 (최종 상태 계산용)
            row["stage_judgments"] = {st: state(p.stage_key(rec, st)) for st in all_stages}
    if module.finalize_rows:
        module.finalize_rows(rows, stage)
    return (pd.to_datetime(data_as_of).to_pydatetime() if data_as_of is not None else None), rows


async def _detail(code: str, key: str, user: AuthUser, s: AsyncSession) -> ItemDetail:
    module = get_project(code, "judgment")
    assert module.item_detail is not None
    detail = await module.item_detail(_ctx(module, user, stage=_key_stage(module, key)), key)
    rec = (await PgJudgmentRepo(s).get_current(code, [key])).get(key)
    detail.judgment = to_state(rec) if rec else None
    detail.version = rec.version if rec else 0
    return detail


@router.get("/projects/{code}/items/detail", response_model=ItemDetail)
async def item_detail(
    code: str, key: str = Query(..., description="target_key"),
    user: AuthUser = Depends(require_project_role("viewer")), s: AsyncSession = Depends(get_session),
) -> ItemDetail:
    return await _detail(code, key, user, s)


# ---------------------------------------------------------------- 판정
@router.post("/projects/{code}/judgments", response_model=JudgmentState)
async def post_judgment(
    code: str, body: SaveJudgmentIn,
    user: AuthUser = Depends(require_project_role("judge")), s: AsyncSession = Depends(get_session),
) -> JudgmentState:
    module = get_project(code, "judgment")
    assert module.item_detail is not None
    detail = await module.item_detail(_ctx(module, user, stage=_key_stage(module, body.key)), body.key)
    return await save_judgment(PgJudgmentRepo(s), module, user, body, detail)


@router.get("/projects/{code}/judgments/history", response_model=list[HistoryEvent])
async def judgment_history(
    code: str, key: str, user: AuthUser = Depends(require_project_role("viewer")),
    s: AsyncSession = Depends(get_session),
) -> list[HistoryEvent]:
    get_project(code, "judgment")
    recs = await PgJudgmentRepo(s).history(code, key)
    return [HistoryEvent(action=r.action, result_code=r.result_code, comment=r.comment,  # type: ignore[arg-type]
                         judged_by_name=r.judged_by_name, judged_at=r.judged_at, version=r.version,
                         evidence=r.evidence) for r in recs]


# ---------------------------------------------------------------- 판정 이력 목록·엑셀
LOG_LIMIT = 500  # 화면 목록은 최신 500건까지 (더 오래된 것은 기간을 좁히거나 엑셀로 받는다)
LOG_DEFAULT_DAYS = 30


def _stage_parts(module, code: str) -> list[str]:
    """판정 단계의 key_extra → 판정 키 조각 (make_target_key와 같은 정규화: 키·값 대문자, 값 앞뒤 공백 제거)"""
    st = module.project.stage(code)
    return [f"{k.upper()}={str(v).strip().upper()}" for k, v in st.key_extra.items()]


def _log_query(module, request: Request, limit: int) -> tuple[LogQuery, dict[str, str]]:
    """판정 이력 조건. from·to는 KST 날짜이고 to는 그 날 0시 전까지 (화면 기본값 to = 내일, 판정 대상 목록과 같다).
    돌려주는 dict는 감사 로그·조건 시트에 남길 값이다."""
    qp = request.query_params
    p = module.project
    try:
        d_to = date.fromisoformat(qp["to"]) if qp.get("to") else datetime.now(KST).date() + timedelta(days=1)
        d_from = date.fromisoformat(qp["from"]) if qp.get("from") else d_to - timedelta(days=LOG_DEFAULT_DAYS)
    except ValueError:
        raise AppError(ErrorCode.VALIDATION_ERROR, "기간 형식은 YYYY-MM-DD입니다.") from None
    if d_from > d_to:
        raise AppError(ErrorCode.VALIDATION_ERROR, "기간 시작이 끝보다 늦습니다.")
    if (d_to - d_from).days > 366:
        raise AppError(ErrorCode.VALIDATION_ERROR, "조회 기간은 1년 이내로 지정해 주세요.")
    rc = qp.get("result_code") or None
    if rc and rc not in {c.code for c in p.result_codes}:
        raise AppError(ErrorCode.VALIDATION_ERROR, "판정 결과 값을 확인해 주세요.")
    stage = qp.get("stage") or None
    q = LogQuery(since=datetime.combine(d_from, time(), KST), until=datetime.combine(d_to, time(), KST),
                 result_code=rc, judged_by=(qp.get("judged_by") or "").strip() or None,
                 q=(qp.get("q") or "").strip() or None, limit=limit)
    if stage:
        try:
            p.stage(stage)
        except KeyError:
            raise AppError(ErrorCode.VALIDATION_ERROR, f"판정 단계를 찾을 수 없습니다: {stage}") from None
        if stage == DEFAULT_STAGE:  # 기본 단계 = 다른 단계 키가 아닌 것
            q.key_lacks = [_stage_parts(module, st.code) for st in p.stages]
        else:
            q.key_has = _stage_parts(module, stage)
    shown = {"from": d_from.isoformat(), "to": d_to.isoformat(), "stage": stage or "", "result_code": rc or "",
             "judged_by": q.judged_by or "", "q": q.q or ""}
    return q, {k: v for k, v in shown.items() if v}


async def _log_rows(code: str, request: Request, s: AsyncSession, limit: int
                    ) -> tuple[list[JudgmentLogRow], dict[str, str]]:
    module = get_project(code, "judgment")
    query, shown = _log_query(module, request, limit)
    recs = await PgJudgmentRepo(s).log(code, query)
    rows = [JudgmentLogRow(target_key=r.target_key, attrs=r.target_attrs, stage=_key_stage(module, r.target_key),
                           action=r.action, result_code=r.result_code, comment=r.comment,  # type: ignore[arg-type]
                           judged_by_name=r.judged_by_name, judged_at=r.judged_at, version=r.version) for r in recs]
    return rows, shown


@router.get("/projects/{code}/judgments", response_model=list[JudgmentLogRow])
async def judgment_log(
    code: str, request: Request, user: AuthUser = Depends(require_project_role("viewer")),
    s: AsyncSession = Depends(get_session),
) -> list[JudgmentLogRow]:
    """판정 이력 목록 (최신순, LOG_LIMIT건까지). 조건: from·to(KST 날짜), stage, result_code, judged_by, q"""
    rows, _ = await _log_rows(code, request, s, LOG_LIMIT)
    return rows


@router.get("/projects/{code}/history/export", response_class=Response,
            responses={200: {"content": {XLSX_MEDIA_TYPE: {}}, "description": "엑셀 파일"}})
async def export_history(
    code: str, request: Request, user: AuthUser = Depends(require_project_role("viewer")),
    s: AsyncSession = Depends(get_session),
) -> Response:
    """판정 이력 엑셀. 화면 목록과 같은 조건, 같은 순서(최신순). 화면은 500건까지지만 엑셀은 MAX_ROWS까지.
    파일 응답이라 Pydantic 응답 모델 규칙의 예외다 (docs/decisions/excel-export-decision.md 3.1)."""
    module = get_project(code, "judgment")
    rows, shown = await _log_rows(code, request, s, MAX_ROWS + 1)
    check_limit(len(rows))
    p = module.project
    stage_labels = {DEFAULT_STAGE: p.default_stage_label or "기본", **{st.code: st.label for st in p.stages}}
    now = datetime.now(UTC)
    ctx = ExportContext(project=p, kind="history", user_name=user.name, user_emp_no=user.emp_no,
                        server_filters=shown, now=now)
    content = build_history_workbook([r.model_dump(mode="json") for r in rows], ctx, stage_labels)
    s.add(AuditLog(actor_id=user.id, action="export_history", target={"project": code},
                   detail={"filters": shown, "rows": len(rows)}))
    await s.commit()
    return Response(content=content, media_type=XLSX_MEDIA_TYPE,
                    headers={"Content-Disposition": content_disposition(file_name(p.name, "history", now)),
                             "Cache-Control": "no-store"})


# ---------------------------------------------------------------- 권한 요청·멤버
@router.post("/projects/{code}/access-requests", response_model=OkResponse)
async def request_access(
    code: str, body: AccessRequestIn, user: AuthUser = Depends(current_user), s: AsyncSession = Depends(get_session),
) -> OkResponse:
    if get_project(code).project.kind == "dashboard" and body.requested_role != "viewer":
        raise AppError(ErrorCode.VALIDATION_ERROR, "대시보드는 판정이 없어 조회 권한만 요청할 수 있습니다.")
    pid = await s.scalar(select(Project.id).where(Project.code == code))
    await s.execute(insert(AccessRequest).values(project_id=pid, user_id=user.id, requested_role=body.requested_role,
                                                 reason=body.reason))
    await s.commit()
    managers = (await s.scalars(
        select(User.emp_no).join(ProjectMember, ProjectMember.user_id == User.id)
        .where(ProjectMember.project_id == pid, ProjectMember.role == "manager")
    )).all()
    await get_connectors().notifier.send(
        f"access:{code}:{user.emp_no}", f"[권한 요청] {user.name}님이 {code} {body.requested_role} 권한을 요청했습니다.",
        list(managers), "info")
    return OkResponse()


class DecideIn(BaseModel):
    decision: Literal["approved", "rejected"]


@router.post("/projects/{code}/access-requests/{request_id}/decide", response_model=OkResponse)
async def decide_access(
    code: str, request_id: int, body: DecideIn,
    user: AuthUser = Depends(require_project_role("manager")), s: AsyncSession = Depends(get_session),
) -> OkResponse:
    req = await s.get(AccessRequest, request_id)
    pid = await s.scalar(select(Project.id).where(Project.code == code))
    if req is None or req.project_id != pid or req.status != "pending":
        raise AppError(ErrorCode.NOT_FOUND)
    req.status, req.decided_by, req.decided_at = body.decision, user.id, datetime.now(UTC)
    if body.decision == "approved":
        existing = await s.get(ProjectMember, (pid, req.user_id))
        if existing:
            existing.role = req.requested_role
        else:
            s.add(ProjectMember(project_id=pid, user_id=req.user_id, role=req.requested_role))
    s.add(AuditLog(actor_id=user.id, action=f"access_{body.decision}",
                   target={"project": code, "user_id": req.user_id, "role": req.requested_role}))
    await s.commit()
    requester = await s.get(User, req.user_id)
    if requester:
        await get_connectors().notifier.send(
            f"access-result:{request_id}", f"[권한 요청 결과] {code}: {body.decision}", [requester.emp_no], "info")
    return OkResponse()


# ---------------------------------------------------------------- 배치 재실행
class RerunIn(BaseModel):
    date_from: str | None = None
    date_to: str | None = None


@router.post("/projects/{code}/batches/{job}/rerun", response_model=OkResponse)
async def rerun_batch(
    code: str, job: str, body: RerunIn,
    user: AuthUser = Depends(require_project_role("manager")), s: AsyncSession = Depends(get_session),
) -> OkResponse:
    if job not in {j.name for j in get_project(code).project.jobs}:
        raise AppError(ErrorCode.NOT_FOUND)
    await s.execute(insert(BatchRequest).values(project_code=code, job_name=job, requested_by=user.id,
                                                params=body.model_dump(exclude_none=True) or None))
    await s.commit()
    return OkResponse()


# ---------------------------------------------------------------- 사용자 설정
_PREF_KEYS = {"favorites", "table_columns", "saved_filters", "theme", "density", "marker_shapes", "only_fail"}


@router.get("/preferences/{scope}/{key}")
async def get_pref(scope: str, key: str, user: AuthUser = Depends(current_user),
                   s: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    if key not in _PREF_KEYS:
        raise AppError(ErrorCode.NOT_FOUND)
    return {"value": await PgPreferenceRepo(s).get(user.id, scope, key)}


class PrefIn(BaseModel):
    value: Any


@router.put("/preferences/{scope}/{key}", response_model=OkResponse)
async def put_pref(scope: str, key: str, body: PrefIn, user: AuthUser = Depends(current_user),
                   s: AsyncSession = Depends(get_session)) -> OkResponse:
    if key not in _PREF_KEYS:
        raise AppError(ErrorCode.NOT_FOUND)
    if len(json.dumps(body.value, default=str)) > 50_000:
        raise AppError(ErrorCode.VALIDATION_ERROR, "설정값이 너무 큽니다.")
    await PgPreferenceRepo(s).put(user.id, scope, key, body.value)
    return OkResponse()


# ---------------------------------------------------------------- 프론트 오류 수집
@router.post("/client-errors", response_model=OkResponse)
async def client_error(body: ClientErrorIn, user: AuthUser = Depends(current_user)) -> OkResponse:
    log.warning("client error", extra={"fields": body.model_dump()})
    return OkResponse()


# ---------------------------------------------------------------- 시작 시 프로젝트 동기화
async def sync_projects_to_db(s: AsyncSession) -> None:
    """config.py 선언을 core.projects / judge.result_codes에 반영한다 (추가·갱신만, 삭제는 하지 않음)."""
    from sqlalchemy.dialects.postgresql import insert as pg_insert

    from app.core.models import ResultCode

    for code, m in discover_projects().items():
        p = m.project
        stmt = pg_insert(Project).values(code=code, name=p.name, category=p.category, refresh_mode=p.refresh_mode,
                                         cache_ttl_sec=p.cache_ttl_sec)
        stmt = stmt.on_conflict_do_update(index_elements=[Project.code], set_={
            "name": p.name, "category": p.category, "refresh_mode": p.refresh_mode, "cache_ttl_sec": p.cache_ttl_sec})
        await s.execute(stmt)
        pid = await s.scalar(select(Project.id).where(Project.code == code))
        for i, rc in enumerate(p.result_codes):
            rstmt = pg_insert(ResultCode).values(project_id=pid, code=rc.code, label=rc.label, color=rc.color,
                                                 color_dark=rc.color_dark, sort_order=i)
            rstmt = rstmt.on_conflict_do_update(index_elements=[ResultCode.project_id, ResultCode.code], set_={
                "label": rc.label, "color": rc.color, "color_dark": rc.color_dark, "sort_order": i, "is_active": True})
            await s.execute(rstmt)
        codes = [rc.code for rc in p.result_codes]
        await s.execute(update(ResultCode).where(ResultCode.project_id == pid, ResultCode.code.not_in(codes))
                        .values(is_active=False))
    await s.commit()
