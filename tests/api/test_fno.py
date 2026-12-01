from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoContract, FnoSeries
from tests.conftest import FakeAngel
from tests.fno.helpers import chain, master_row

SECRET = "s" * 40
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
CONTRACTS = "/api/cron/fno/contracts"
SYNC = "/api/cron/fno/sync"
HEALTH = "/api/fno/data-health"


@pytest.fixture(autouse=True)
def _secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)


def auth(secret: str = SECRET) -> dict[str, str]:
    return {"Authorization": f"Bearer {secret}"}


def rows() -> list[dict[str, object]]:
    soon = date.today() + timedelta(days=7)
    return [
        master_row("901", "FUT", soon + timedelta(days=20)),
        *chain(soon, range(25000, 27050, 50), 1000),
        {**master_row("5", "CE", soon, 100), "name": "BANKNIFTY"},
    ]


@pytest.mark.parametrize("url", [CONTRACTS, SYNC])
def test_cron_needs_the_secret(client: TestClient, url: str) -> None:
    assert client.post(url, json={}).status_code == 401
    assert client.post(url, json={}, headers=auth("x" * 40)).status_code == 401


def test_contracts_upload(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    res = client.post(CONTRACTS, json={"rows": rows()}, headers=auth())
    assert res.status_code == 200 and res.json() == {"saved": 83, "dropped": 0}
    with session_factory() as s:
        fut = s.get(FnoContract, "901")
        assert fut is not None and fut.kind == "FUT" and fut.lot_size == 65
        assert s.get(FnoContract, "5") is None  # Bank Nifty is not configured yet


def test_sync_skips_without_owner_session(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=FRIEND)  # the friend's session is never used
    calls = len(fake_angel.calls)
    res = client.post(SYNC, json={}, headers=auth()).json()
    assert res["status"] == "skipped" and res["reason"] == "no_owner_session"
    assert len(fake_angel.calls) == calls


def test_sync_records_with_owner_session(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    client.post(CONTRACTS, json={"rows": rows()}, headers=auth())
    client.post("/api/auth/login", json=OWNER)
    res = client.post(SYNC, json={"budget_s": 55}, headers=auth()).json()
    assert res["status"] == "ok" and res["done"] and res["synced"] >= 6
    with session_factory() as s:
        assert s.get(FnoSeries, ("99926000", "5m")) is not None
        assert s.get(FnoSeries, ("901", "5m")) is not None


def test_session_expired_is_reported(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=OWNER)
    fake_angel.reject_candles = True
    res = client.post(SYNC, json={}, headers=auth()).json()
    assert res["status"] == "skipped" and res["reason"] == "angel_session_expired"


def test_health_needs_login(client: TestClient) -> None:
    assert client.get(HEALTH).status_code == 401


def test_health_after_upload(client: TestClient) -> None:
    client.post(CONTRACTS, json={"rows": rows()}, headers=auth())
    client.post("/api/auth/login", json=OWNER)
    body = client.get(HEALTH).json()
    (c,) = body["contracts"]
    assert c["underlying"] == "Nifty 50" and c["count"] == 83 and c["lot_size"] == 65
    assert c["strike_step"] == "50.00" and not c["stale"]
    assert body["series"] == [] and body["options"]["contracts"] == 0
    assert body["options"]["stale"]
