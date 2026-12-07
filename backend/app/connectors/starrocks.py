"""StarRocks 커넥터: SQL 파일 + 파라미터 → DataFrame.

- SQL은 app/projects/<project>/queries/<name>.sql 에서 읽는다. 쿼리 이름은 "<project>/<name>".
- 파라미터는 :name 자리표시자로 쓴다. 예) WHERE lot_id = :lot_id AND ts >= :from
- TODO(확인 필요): StarRocks API가 파라미터 바인딩을 지원하면 render_sql 대신 params를 그대로 넘긴다.
- TODO(확인 필요): 실제 요청·응답 형식(_post)을 사내 API 스펙에 맞춘다.
"""

import datetime as dt
import re
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

import httpx
import pandas as pd

from app.connectors.base import BaseConnector, UpstreamAuthError
from app.core.config import get_settings
from app.core.errors import AppError, ErrorCode

PROJECTS_DIR = Path(__file__).resolve().parent.parent / "projects"
_PARAM = re.compile(r"(?<!:):([a-zA-Z_][a-zA-Z0-9_]*)")


@lru_cache(maxsize=256)
def load_sql(query_name: str) -> str:
    project, _, name = query_name.partition("/")
    if not project or not name or ".." in query_name:
        raise ValueError(f"잘못된 쿼리 이름: {query_name}")
    path = PROJECTS_DIR / project / "queries" / f"{name}.sql"
    return path.read_text(encoding="utf-8")


def sql_literal(value: Any) -> str:
    """값을 SQL 리터럴로 안전하게 변환한다. 식별자(컬럼명)에는 쓰지 않는다."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int | float | Decimal):
        return repr(value) if not isinstance(value, Decimal) else str(value)
    if isinstance(value, dt.datetime):
        return f"'{value.strftime('%Y-%m-%d %H:%M:%S')}'"
    if isinstance(value, dt.date):
        return f"'{value.isoformat()}'"
    if isinstance(value, list | tuple | set):
        if not value:
            raise ValueError("빈 목록은 IN 조건에 쓸 수 없습니다.")
        return "(" + ", ".join(sql_literal(v) for v in value) + ")"
    text = str(value)
    if "\x00" in text:
        raise ValueError("허용되지 않는 문자")
    return "'" + text.replace("\\", "\\\\").replace("'", "''") + "'"


def render_sql(sql: str, params: dict[str, Any]) -> str:
    used = set(_PARAM.findall(sql))
    missing = used - params.keys()
    if missing:
        raise ValueError(f"SQL 파라미터 누락: {sorted(missing)}")
    return _PARAM.sub(lambda m: sql_literal(params[m.group(1)]), sql)


class StarRocksConnector(BaseConnector):
    name = "starrocks"

    def __init__(self) -> None:
        s = get_settings()
        self.timeout_sec = s.starrocks_timeout_sec
        self.max_concurrency = s.starrocks_max_concurrency
        self.max_rows = s.starrocks_max_rows
        super().__init__()
        self._client = httpx.AsyncClient(
            base_url=s.starrocks_url,
            headers={"Authorization": f"Bearer {s.starrocks_token}"},
            timeout=self.timeout_sec,
        )

    async def query(self, query_name: str, params: dict[str, Any] | None = None) -> pd.DataFrame:
        params = params or {}
        sql = render_sql(load_sql(query_name), params)

        async def run() -> pd.DataFrame:
            return await self._post(sql)

        df = await self._call(query_name, (query_name, params), run)
        if len(df) > self.max_rows:
            raise AppError(ErrorCode.VALIDATION_ERROR, "조회 결과가 너무 많습니다. 조건을 줄여 주세요.",
                           {"rows": len(df), "max_rows": self.max_rows})
        return df

    async def _post(self, sql: str) -> pd.DataFrame:
        # TODO(확인 필요): 사내 StarRocks API 스펙에 맞게 수정
        resp = await self._client.post("/query", json={"sql": sql, "format": "json"})
        if resp.status_code in (401, 403):
            raise UpstreamAuthError()
        resp.raise_for_status()
        body = resp.json()
        rows = body.get("data", body) if isinstance(body, dict) else body
        return pd.DataFrame(rows)

    async def health(self) -> dict[str, Any]:
        try:
            await self._post("SELECT 1")
            return {"source": self.name, "ok": True}
        except UpstreamAuthError:
            return {"source": self.name, "ok": False, "reason": "auth"}
        except Exception as exc:  # noqa: BLE001
            return {"source": self.name, "ok": False, "reason": type(exc).__name__}


class FakeStarRocksConnector(BaseConnector):
    """가짜 커넥터: app/projects/<project>/fakes.py의 FAKE_QUERIES[name](params)로 DataFrame을 만든다."""

    name = "starrocks"

    async def query(self, query_name: str, params: dict[str, Any] | None = None) -> pd.DataFrame:
        import importlib

        project, _, name = query_name.partition("/")
        load_sql(query_name)  # SQL 파일 존재 확인
        fakes = importlib.import_module(f"app.projects.{project}.fakes")
        fn = fakes.FAKE_QUERIES.get(name)
        if fn is None:
            raise RuntimeError(f"{project}/fakes.py의 FAKE_QUERIES에 '{name}'이 없습니다.")

        async def run() -> pd.DataFrame:
            return fn(params or {})

        return await self._call(query_name, (query_name, params or {}), run)
