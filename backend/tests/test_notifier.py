"""알림은 부가 기능: 발송 실패가 본 작업(권한 요청, 배치 결과 기록)을 실패시키지 않는다."""

import httpx
import pytest

from app.connectors.notifier import Notifier


@pytest.fixture
def notifier(monkeypatch: pytest.MonkeyPatch) -> Notifier:
    n = Notifier(fake=False)
    n.retries = 0  # 테스트 속도: 재시도 대기 없이 바로 실패

    async def fail(*_: object, **__: object) -> None:
        raise httpx.ConnectError("down")

    monkeypatch.setattr(n._client, "post", fail)
    return n


async def test_send_failure_returns_false_without_raising(notifier: Notifier) -> None:
    assert await notifier.send("k", "text", ["100001"]) is False


async def test_failed_alert_is_not_deduplicated(notifier: Notifier) -> None:
    await notifier.send("k", "text", ["100001"])
    assert "k" not in notifier._last_sent  # 실패한 알림은 다음 호출 때 다시 시도한다


async def test_unexpected_error_is_swallowed(notifier: Notifier, monkeypatch: pytest.MonkeyPatch) -> None:
    async def boom(*_: object, **__: object) -> None:
        raise ValueError("bad config")

    monkeypatch.setattr(notifier._client, "post", boom)
    assert await notifier.send("k2", "text", []) is False
