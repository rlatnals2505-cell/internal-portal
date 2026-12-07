"""사내 메신저 봇 알림. 같은 알림은 1시간에 한 번만 보내고, 복구되면 '복구됨'을 한 번 보낸다.

TODO(확인 필요): 사내 메신저 봇 발송 API 형식.
TODO: worker가 여러 개면 중복 억제 상태를 DB(ops)로 옮긴다.
"""

import logging
import time
from typing import Literal

import httpx

from app.connectors.base import BaseConnector
from app.core.config import get_settings
from app.core.errors import AppError

log = logging.getLogger("app.notifier")
Level = Literal["info", "warning", "error"]


class Notifier(BaseConnector):
    name = "notifier"
    timeout_sec = 10.0
    dedup_sec = 3600

    def __init__(self, fake: bool = False) -> None:
        super().__init__()
        self._fake = fake
        self._last_sent: dict[str, float] = {}
        s = get_settings()
        self._client = None if fake else httpx.AsyncClient(
            base_url=s.notifier_url, headers={"Authorization": f"Bearer {s.notifier_token}"}, timeout=self.timeout_sec
        )

    async def send(self, alert_key: str, text: str, to_emp_nos: list[str], level: Level = "warning") -> bool:
        now = time.time()
        if now - self._last_sent.get(alert_key, 0) < self.dedup_sec:
            return False
        self._last_sent[alert_key] = now
        if self._fake or self._client is None:
            log.info("notify (fake)", extra={"fields": {"alert_key": alert_key, "to": to_emp_nos, "text": text}})
            return True

        async def run() -> None:
            # TODO(확인 필요): 사내 메신저 봇 API
            resp = await self._client.post("/send", json={"to": to_emp_nos, "text": text, "level": level})
            resp.raise_for_status()

        # 알림은 부가 기능이다. 발송 실패가 권한 요청·배치 결과 같은 본 작업을 실패로 만들지 않게 한다.
        try:
            await self._call("send", (alert_key, now), run)
        except Exception as exc:  # noqa: BLE001 - 설정 오류(빈 URL 등)도 본 작업을 막지 않는다
            if not isinstance(exc, AppError):  # AppError는 base가 이미 로그를 남김
                log.exception("notify failed", extra={"fields": {"alert_key": alert_key}})
            self._last_sent.pop(alert_key, None)  # 다음에 다시 보낼 수 있게
            return False
        return True

    async def resolve(self, alert_key: str, text: str, to_emp_nos: list[str]) -> None:
        if self._last_sent.pop(alert_key, None) is not None:
            await self.send(f"{alert_key}:resolved:{time.time()}", f"[복구됨] {text}", to_emp_nos, "info")
