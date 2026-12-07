"""판정 단계(Project.stages): 단계별 판정 키, 단계 화면 설정, 목록에 단계별 판정·finalize_rows 붙이기."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pandas as pd
import pytest
from starlette.requests import Request

from app.core import api
from app.core.auth import AuthUser
from app.core.project import DEFAULT_STAGE, Filter, Project, Stage, get_project
from app.core.schemas import ColumnSpec, ResultCodeSpec
from app.repositories.base import JudgmentRecord


def _project(**kw: Any) -> Project:
    return Project(
        code="p", name="P", category="c", refresh_mode="daily", target_key_fields=["pub_no"],
        columns=[ColumnSpec(name="pub_no", label="PUB")], result_codes=[ResultCodeSpec(code="OK", label="OK")],
        filters=[Filter("period", "기간", "date_range", server=True, default_days=30)], **kw)


def test_stage_keys_keep_default_key_and_separate_stages() -> None:
    p = _project(stages=[Stage("yield", "수율", [ColumnSpec(name="x", label="X")], {"stage": "YIELD"})])
    row = {"pub_no": "pub-1", "other": 3}
    assert p.stage_key(row, DEFAULT_STAGE) == "PUB_NO=PUB-1"  # 기존 판정 키는 그대로
    assert p.stage_key(row, "yield") == "PUB_NO=PUB-1|STAGE=YIELD"
    assert p.stage_of_key("PUB_NO=PUB-1") == DEFAULT_STAGE
    assert p.stage_of_key("PUB_NO=PUB-1|STAGE=YIELD") == "yield"
    view = p.stage_view("yield")
    assert [c.name for c in view.columns] == ["x"] and view.filters == p.filters  # 비운 값은 프로젝트 값
    assert p.stage_view(None) is p
    with pytest.raises(KeyError):
        p.stage("nope")


def test_stage_validation() -> None:
    with pytest.raises(ValueError):
        Stage("y", "Y", [], {})  # 키를 구분할 값이 없으면 단계끼리 판정이 섞인다
    with pytest.raises(ValueError):
        _project(stages=[Stage(DEFAULT_STAGE, "x", [], {"stage": "X"})])


def _rec(key: str, code: str) -> JudgmentRecord:
    return JudgmentRecord(id=1, project_code="change_point", target_key=key, target_attrs={}, result_code=code,
                          result_detail=None, comment=None, judged_by=1, judged_by_name="홍길동",
                          judged_at=datetime.now(UTC), version=1)


class _Repo:
    def __init__(self, _s: Any) -> None: ...

    async def get_current(self, _code: str, _keys: list[str] | None = None) -> dict[str, JudgmentRecord]:
        return {k: _rec(k, c) for k, c in _JUDGED.items()}


_JUDGED = {"PUB_NO=PUB-00049": "OK", "PUB_NO=PUB-00049|STAGE=YIELD": "NG", "PUB_NO=PUB-00052": "OK"}


async def _passthrough(_key: str, _ttl: int, fetch: Any, **_kw: Any) -> pd.DataFrame:
    return await fetch()


def _request(qs: str) -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "query_string": qs.encode(), "headers": []})


@pytest.mark.parametrize("stage", ["", "yield"])
async def test_item_rows_attach_stage_judgments_and_final(monkeypatch: pytest.MonkeyPatch, stage: str) -> None:
    monkeypatch.setattr(api, "PgJudgmentRepo", _Repo)
    monkeypatch.setattr(api, "cached_frame", _passthrough)
    user = AuthUser(id=1, emp_no="1", name="u", dept=None, is_admin=True)
    to = date.today() + timedelta(days=1)
    qs = f"from={(to - timedelta(days=60)).isoformat()}&to={to.isoformat()}" + (f"&stage={stage}" if stage else "")
    _, rows = await api._item_rows("change_point", _request(qs), user, None)  # type: ignore[arg-type]
    by_pub = {r["pub_no"]: r for r in rows}
    r49 = by_pub["PUB-00049"]
    assert r49["stage_judgments"]["main"]["result_code"] == "OK"
    assert r49["stage_judgments"]["yield"]["result_code"] == "NG"
    assert r49["final_status"] == "이상 있음"  # Inline OK + 수율 NG
    if stage == "yield":
        assert r49["target_key"] == "PUB_NO=PUB-00049|STAGE=YIELD" and r49["judgment"]["result_code"] == "NG"
        assert r49["first_status"] == "이상 없음"
    else:
        assert r49["target_key"] == "PUB_NO=PUB-00049" and r49["judgment"]["result_code"] == "OK"
        assert r49["yield_status"] == "이상 있음"
        assert by_pub["PUB-00052"]["final_status"] == "수율 대기"


async def test_unknown_stage_is_not_found() -> None:
    from app.core.errors import AppError

    with pytest.raises(AppError):
        api._stage(get_project("change_point"), _request("stage=nope"))
