"""커넥터 묶음. 프로젝트 코드는 ctx.connectors.starrocks.query(...) 형태로만 외부 데이터에 접근한다.

새 사내 API는 이 폴더에 파일을 추가하고 Connectors에 필드를 추가한다 (core 변경 → 관리자 승인).
"""

from dataclasses import dataclass
from functools import lru_cache

from app.connectors.emp import EmpConnector, FakeEmpConnector
from app.connectors.notifier import Notifier
from app.connectors.starrocks import FakeStarRocksConnector, StarRocksConnector
from app.core.config import get_settings


@dataclass
class Connectors:
    starrocks: StarRocksConnector | FakeStarRocksConnector
    emp: EmpConnector | FakeEmpConnector
    notifier: Notifier

    def all(self) -> list:
        return [self.starrocks, self.emp, self.notifier]


@lru_cache
def get_connectors() -> Connectors:
    fake = get_settings().use_fake_connectors
    return Connectors(
        starrocks=FakeStarRocksConnector() if fake else StarRocksConnector(),
        emp=FakeEmpConnector() if fake else EmpConnector(),
        notifier=Notifier(fake=fake),
    )
