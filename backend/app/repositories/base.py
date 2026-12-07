"""저장소 계층 인터페이스. 앱 코드는 이 인터페이스만 쓰고, 실제 DB(PostgreSQL / MongoDB)는 뒤에 숨긴다."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Protocol


@dataclass
class JudgmentRecord:
    id: int | str
    project_code: str
    target_key: str
    target_attrs: dict[str, Any]
    result_code: str
    result_detail: dict[str, Any] | None
    comment: str | None
    judged_by: int | str
    judged_by_name: str
    judged_at: datetime
    version: int


@dataclass
class HistoryRecord:
    action: str
    result_code: str | None
    comment: str | None
    judged_by_name: str
    judged_at: datetime
    version: int
    evidence: dict[str, Any] | None


@dataclass
class LogRecord:
    """판정 이력 목록(프로젝트 전체)의 한 줄: 이력 이벤트 + 대상"""

    target_key: str
    target_attrs: dict[str, Any]
    action: str
    result_code: str | None
    comment: str | None
    judged_by_name: str
    judged_at: datetime
    version: int


@dataclass
class LogQuery:
    """판정 이력 목록 조건. 시각은 시간대 포함 [since, until)."""

    since: datetime | None = None
    until: datetime | None = None
    result_code: str | None = None
    judged_by: str | None = None  # 판정자 이름 일부 (대소문자 무시)
    q: str | None = None  # 판정 키 일부 (대소문자 무시)
    key_has: list[str] = field(default_factory=list)  # 판정 키에 모두 있어야 하는 "KEY=VALUE" 조각 (판정 단계)
    key_lacks: list[list[str]] = field(default_factory=list)  # 묶음마다, 모두 있으면 뺀다 (다른 판정 단계)
    limit: int = 500


def key_has_part(target_key: str, part: str) -> bool:
    """판정 키(KEY=VALUE|KEY=VALUE)에 그 조각이 통째로 있나. 저장소 구현과 테스트가 같은 규칙을 쓴다."""
    return part in target_key.split("|")


@dataclass
class SaveCommand:
    project_code: str
    target_key: str
    target_attrs: dict[str, Any]
    result_code: str
    result_detail: dict[str, Any] | None
    comment: str | None
    user_id: int | str
    expected_version: int  # 0이면 새 판정
    evidence: dict[str, Any]


class JudgmentConflict(Exception):
    def __init__(self, latest: JudgmentRecord | None):
        self.latest = latest


class JudgmentRepo(Protocol):
    async def get_current(self, project_code: str, target_keys: list[str] | None = None) -> dict[str, JudgmentRecord]: ...
    async def save(self, cmd: SaveCommand) -> JudgmentRecord: ...  # 충돌 시 JudgmentConflict
    async def history(self, project_code: str, target_key: str) -> list[HistoryRecord]: ...
    async def log(self, project_code: str, query: LogQuery) -> list[LogRecord]: ...  # 최신순, query.limit건까지


class CacheRepo(Protocol):
    async def get(self, key: str) -> bytes | None: ...
    async def put(self, key: str, payload: bytes, ttl_sec: int, project_code: str | None, row_count: int) -> None: ...
    async def purge_expired(self) -> int: ...


class PreferenceRepo(Protocol):
    async def get(self, user_id: int | str, scope: str, key: str) -> Any | None: ...
    async def put(self, user_id: int | str, scope: str, key: str, value: Any) -> None: ...
