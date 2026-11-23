from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from tests.conftest import FakeAngel

SECRET = "s" * 40
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321"}
URL = "/api/cron/update-candles"


@pytest.fixture(autouse=True)
def _secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)


def auth(secret: str = SECRET) -> dict[str, str]:
    return {"Authorization": f"Bearer {secret}"}


def rows(n: int) -> list[list[object]]:
    d = date.today()
    out: list[list[object]] = []
    while len(out) < n:
        if d.weekday() < 5:
            out.append([f"{d.isoformat()}T00:00:00+05:30", 10, 11, 9, 10, 100])
        d -= timedelta(days=1)
    return sorted(out, key=lambda r: str(r[0]))


def test_rejects_missing_or_wrong_secret(client: TestClient) -> None:
    assert client.post(URL).status_code == 401
    assert client.post(URL, headers=auth("x" * 40)).status_code == 401
    assert client.post(URL, headers={"Authorization": SECRET[:-1]}).status_code == 401


def test_not_configured(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", "too-short")
    res = client.post(URL, headers=auth())
    assert res.status_code == 503


def test_skips_without_owner_session(client: TestClient, fake_angel: FakeAngel) -> None:
    res = client.post(URL, headers=auth())
    assert res.status_code == 200
    assert res.json() == {"status": "skipped", "reason": "no_owner_session", "results": []}
    assert fake_angel.calls == []


def test_never_uses_friend_session(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=FRIEND)
    calls = len(fake_angel.calls)
    res = client.post(URL, headers=auth())
    assert res.json()["reason"] == "no_owner_session"
    assert len(fake_angel.calls) == calls


def test_updates_with_owner_session(client: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.candles = rows(30)
    client.post("/api/auth/login", json=OWNER)
    client.cookies.clear()  # the cron has no browser cookie
    res = client.post(URL, headers=auth())
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["results"][0]["symbol"] == "RELIANCE"
    assert body["results"][0]["fetched"] == 30


def test_skips_when_angel_session_expired(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=OWNER)
    fake_angel.reject_candles = True
    res = client.post(URL, headers=auth())
    assert res.json() == {"status": "skipped", "reason": "angel_session_expired", "results": []}


def test_secret_not_in_response_or_logs(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.post(URL, headers=auth())
    assert SECRET not in res.text
    assert SECRET not in " ".join(str(r.__dict__) for r in caplog.records)
