"""판정 저장. 판정은 반드시 save_judgment()로만 저장한다.

- 판정 코드는 프로젝트 config의 result_codes 안에서만 허용
- expected_version으로 동시 수정 충돌 감지 → JUDGMENT_CONFLICT(409) + 최신 판정
- evidence: 판정 당시 화면 조회 조건 + 프로젝트가 고른 근거 요약값 + 데이터 기준시각
"""

from typing import Any

from app.core.auth import AuthUser
from app.core.errors import AppError, ErrorCode
from app.core.project import ProjectModule
from app.core.schemas import ItemDetail, JudgmentState, SaveJudgmentIn
from app.core.target_key import parse_target_key
from app.repositories.base import JudgmentConflict, JudgmentRecord, JudgmentRepo, SaveCommand


def to_state(rec: JudgmentRecord) -> JudgmentState:
    return JudgmentState(result_code=rec.result_code, comment=rec.comment, judged_by_name=rec.judged_by_name,
                         judged_at=rec.judged_at, version=rec.version)


async def save_judgment(
    repo: JudgmentRepo, module: ProjectModule, user: AuthUser, body: SaveJudgmentIn, detail: ItemDetail
) -> JudgmentState:
    project = module.project
    allowed = {rc.code for rc in project.result_codes}
    if body.result_code not in allowed:
        raise AppError(ErrorCode.VALIDATION_ERROR, "허용되지 않는 판정값입니다.",
                       {"result_code": body.result_code, "allowed": sorted(allowed)})
    try:
        attrs = parse_target_key(body.key)
    except ValueError as exc:
        raise AppError(ErrorCode.VALIDATION_ERROR, str(exc)) from exc

    evidence: dict[str, Any] = {
        "query": body.query_context or {},
        "metrics": module.judgment_evidence(detail) if module.judgment_evidence else None,
        "data_as_of": detail.data_as_of.isoformat() if detail.data_as_of else None,
    }
    cmd = SaveCommand(
        project_code=project.code, target_key=body.key, target_attrs=detail.attrs or attrs,
        result_code=body.result_code, result_detail=body.result_detail, comment=body.comment,
        user_id=user.id, expected_version=body.expected_version, evidence=evidence,
    )
    try:
        rec = await repo.save(cmd)
    except JudgmentConflict as conflict:
        latest = to_state(conflict.latest).model_dump(mode="json") if conflict.latest else None
        raise AppError(ErrorCode.JUDGMENT_CONFLICT, detail={"latest": latest}) from None
    return to_state(rec)
