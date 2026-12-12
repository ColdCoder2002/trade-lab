"""Owner reminders: Angel login at 15:30 on trading days, monthly backup copy on the 1st."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session, sessionmaker

from backend.api.routes import cron
from backend.db.models import AuthSession

SECRET = "s" * 40
AUTH = {"Authorization": f"Bearer {SECRET}"}
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
URL = "/api/cron/login-reminder"


@pytest.fixture(autouse=True)
def monday_1530(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setattr(cron, "_now", lambda: datetime(2026, 12, 14, 15, 30, tzinfo=cron.IST))


def expire_at(factory: sessionmaker[Session], when: datetime) -> None:
    with factory() as db:
        db.execute(update(AuthSession).values(expires_at=when))
        db.commit()


def test_reminds_without_a_session(client: TestClient) -> None:
    assert client.post(URL).status_code == 401
    body = client.post(URL, headers=AUTH).json()
    assert body["status"] == "reminded" and body["sent"] is False  # no Telegram link in tests


def test_quiet_when_the_session_lasts_the_evening(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json=OWNER)
    expire_at(session_factory, datetime(2026, 12, 14, 18, 30, tzinfo=UTC))  # 00:00 IST
    assert client.post(URL, headers=AUTH).json() == {
        "status": "skipped",
        "reason": "logged in",
        "sent": False,
    }


def test_reminds_when_the_session_ends_before_the_data_jobs(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json=OWNER)
    expire_at(session_factory, datetime(2026, 12, 14, 11, 0, tzinfo=UTC))  # 16:30 IST
    assert client.post(URL, headers=AUTH).json()["status"] == "reminded"


def test_skips_holidays(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cron, "_now", lambda: datetime(2026, 12, 13, 15, 30, tzinfo=cron.IST))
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
