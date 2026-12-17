"""Telegram link / webhook and strategy auto paper-trading API."""

import pytest
from fastapi.testclient import TestClient

from backend.integrations import telegram
from backend.services import paper, paper_auto
from tests.conftest import FRIEND_KEY
from tests.helpers import OWNER
from tests.paper.helpers import at

SECRET = "s" * 40
HOOK = "h" * 40


@pytest.fixture(autouse=True)
def _alerts_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paper, "now_ts", lambda: at(20, 0))
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", HOOK)
    monkeypatch.setattr(telegram, "send", lambda chat, text: True)


def test_telegram_link_flow(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    assert client.get("/api/telegram").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    off = client.get("/api/telegram").json()
    assert off["configured"] is False and off["linked"] is False
    assert client.post("/api/telegram/link").status_code == 503
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "@tradelab_bot")
    link = client.post("/api/telegram/link").json()
    assert link["url"] == f"https://t.me/tradelab_bot?start={link['code']}"
    update = {"message": {"chat": {"id": 42}, "text": f"/start {link['code']}"}}
    assert client.post("/api/telegram/webhook", json=update).status_code == 401
    ok = client.post(
        "/api/telegram/webhook", json=update, headers={"X-Telegram-Bot-Api-Secret-Token": HOOK}
    )
    assert ok.json() == {"ok": True}
    assert client.get("/api/telegram").json()["linked"] is True
    assert client.patch("/api/telegram", json={"alerts": ["stops"]}).json()["alerts"] == ["stops"]
    assert client.delete("/api/telegram").json()["linked"] is False


def test_system_warnings_are_owner_only(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    client.post("/api/auth/login", json=OWNER)
    owner = client.get("/api/telegram").json()
    assert "system" in owner["kinds"] and "system" in owner["alerts"]
    client.post("/api/auth/logout")

    friend = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": FRIEND_KEY}
    client.post("/api/auth/login", json=friend)
    status = client.get("/api/telegram").json()
    assert "system" not in status["kinds"] and "system" not in status["alerts"]
    picked = client.patch("/api/telegram", json={"alerts": ["fills", "system"]}).json()
    assert picked["alerts"] == ["fills"]


def test_auto_settings_kill_switch_and_job(client: TestClient) -> None:
    assert client.get("/api/paper/auto").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    a = client.get("/api/paper/auto").json()
    assert a["enabled"] is False and a["available"] and "NIFTY50" in a["universes"]
    sid = paper_auto.strategies()[0].id
    body = {"enabled": True, "strategies": [sid], "universe": "NIFTY50", "per_trade": "25000"}
    on = client.put("/api/paper/auto", json=body).json()
    assert on["enabled"] is True and on["strategies"] == [sid] and on["per_trade"] == "25000.00"
    bad = client.put("/api/paper/auto", json=body | {"universe": "MARS"})
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "invalid_auto"
    ran = client.post("/api/cron/paper-auto", headers={"Authorization": f"Bearer {SECRET}"})
    assert ran.json()["users"] == 1 and ran.json()["failed"] == 0
    assert client.post("/api/paper/auto/kill").json()["enabled"] is False
    sent = client.post("/api/cron/telegram-board", headers={"Authorization": f"Bearer {SECRET}"})
    assert sent.json() == {"sent": 0}


def test_board_message_goes_once_per_board_day(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from datetime import date as _date

    from backend.services import alerts as alert_svc
    from backend.services import board as board_svc
    from backend.services import pattern_scan as scan_svc

    client.post("/api/auth/login", json=OWNER)
    sent: list[str] = []
    day = {"d": _date(2026, 12, 16)}
    inst = type("I", (), {"symbol": "RELIANCE"})()
    row = type("R", (), {"score": 80, "close": 125000})()
    monkeypatch.setattr(alert_svc, "enabled", lambda: True)

    def notify(_db: object, _user: int, _kind: str, text: str) -> bool:
        sent.append(text)
        return True

    monkeypatch.setattr(alert_svc, "notify", notify)
    monkeypatch.setattr(board_svc, "latest_day", lambda _db: day["d"])
    monkeypatch.setattr(board_svc, "rows", lambda *_a: [(row, inst)])
    monkeypatch.setattr(scan_svc, "latest_day", lambda _db: None)
    auth = {"Authorization": f"Bearer {SECRET}"}
    assert client.post("/api/cron/telegram-board", headers=auth).json()["sent"] >= 1
    n = len(sent)
    assert client.post("/api/cron/telegram-board", headers=auth).json() == {"sent": 0}
    assert len(sent) == n  # the late second job sends nothing
    day["d"] = _date(2026, 12, 17)
    assert client.post("/api/cron/telegram-board", headers=auth).json()["sent"] >= 1
