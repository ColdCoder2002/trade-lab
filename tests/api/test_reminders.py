"""Reminders: Angel login at 08:30 on trading days (each user), monthly backup copy on the 1st."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from backend.api.routes import cron
from backend.db.models import AuthSession, TelegramLink, User
from backend.integrations import telegram

SECRET = "s" * 40
AUTH = {"Authorization": f"Bearer {SECRET}"}
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
URL = "/api/cron/login-reminder"


@pytest.fixture(autouse=True)
def monday_0830(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setattr(cron, "_now", lambda: datetime(2026, 12, 14, 8, 30, tzinfo=cron.IST))


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[tuple[int, str]]:
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    out: list[tuple[int, str]] = []

    def fake_send(chat: int, text: str) -> bool:
        out.append((chat, text))
        return True

    monkeypatch.setattr(telegram, "send", fake_send)
    return out


def expire_at(factory: sessionmaker[Session], when: datetime) -> None:
    with factory() as db:
        db.execute(update(AuthSession).values(expires_at=when))
        db.commit()


def link(factory: sessionmaker[Session], code: str, chat: int) -> None:
    with factory() as db:
        user = db.scalar(select(User).where(User.client_code == code))
        assert user is not None
        # "fills" only: the login reminder goes out whatever kinds are picked
        db.add(TelegramLink(user_id=user.id, chat_id=chat, alerts="fills"))
        db.commit()


def test_reminds_each_user_without_a_session(
    client: TestClient, session_factory: sessionmaker[Session], sent: list[tuple[int, str]]
) -> None:
    assert client.post(URL).status_code == 401
    assert client.post(URL, headers=AUTH).json() == {
        "status": "done",
        "reason": "",
        "reminded": 0,
        "sent": 0,
    }  # nobody has logged in yet: no users
    client.post("/api/auth/login", json=OWNER)
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json=FRIEND)
    client.post("/api/auth/logout")
    link(session_factory, "OWNER1", 11)
    link(session_factory, "FRIEND2", 22)
    expire_at(session_factory, datetime(2026, 12, 14, 2, 0, tzinfo=UTC))  # 07:30 IST, long gone
    body = client.post(URL, headers=AUTH).json()
    assert body["reminded"] == 2 and body["sent"] == 2
    texts = dict(sent)
    assert "4:10 PM" in texts[11] and "4:10 PM" not in texts[22]
    assert all("Angel login needed" in t for t in texts.values())


def test_quiet_for_a_user_whose_session_lasts_the_day(
    client: TestClient, session_factory: sessionmaker[Session], sent: list[tuple[int, str]]
) -> None:
    client.post("/api/auth/login", json=OWNER)
    link(session_factory, "OWNER1", 11)
    # far ahead: latest_for_client checks expiry against the real clock
    expire_at(session_factory, datetime(2099, 1, 1, tzinfo=UTC))
    body = client.post(URL, headers=AUTH).json()
    assert body["reminded"] == 0 and sent == []


def test_reminds_when_the_session_ends_before_the_evening_jobs(
    client: TestClient, session_factory: sessionmaker[Session], sent: list[tuple[int, str]]
) -> None:
    client.post("/api/auth/login", json=OWNER)
    link(session_factory, "OWNER1", 11)
    expire_at(session_factory, datetime(2026, 12, 14, 11, 0, tzinfo=UTC))  # 16:30 IST
    assert client.post(URL, headers=AUTH).json()["sent"] == 1


def test_skips_holidays(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cron, "_now", lambda: datetime(2026, 12, 13, 8, 30, tzinfo=cron.IST))
    assert client.post(URL, headers=AUTH).json()["reason"] == "market holiday"  # Sunday


def test_backup_reminder_links_the_newest_backup(client: TestClient) -> None:
    url = "/api/cron/backup-reminder"
    art = "https://github.com/o/trade-lab/actions/runs/1/artifacts/2"
    body = {"url": art, "created": "2026-12-07T21:40:00Z", "size_mb": 2.25}
    assert client.post(url, json=body).status_code == 401
    res = client.post(url, json=body, headers=AUTH).json()
    assert "Newest backup: 08 Dec 2026, 2.2 MB" in res["text"]
    assert f'<a href="{art}">Download it</a>' in res["text"]
    assert "No backup found" in client.post(url, json={}, headers=AUTH).json()["text"]
    bad = {"url": "https://evil.example/x"}
    assert client.post(url, json=bad, headers=AUTH).status_code == 422
