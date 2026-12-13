"""Every Angel call uses the caller's own SmartAPI key; other users never see the owner's cache."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import CandleSeries, User
from backend.integrations import angel
from tests.conftest import API_KEY, FRIEND_KEY, FakeAngel

SECRET = "s" * 40
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": FRIEND_KEY}


def daily_rows(n: int, close: int) -> list[list[object]]:
    d = date.today() - timedelta(days=1)
    out: list[list[object]] = []
    while len(out) < n:
        if d.weekday() < 5:
            out.append([f"{d.isoformat()}T00:00:00+05:30", close, close + 1, close - 1, close, 100])
        d -= timedelta(days=1)
    return sorted(out, key=lambda r: str(r[0]))


def candle_calls(fake: FakeAngel) -> list[str]:
    return [c.headers["X-PrivateKey"] for c in fake.calls if c.url.path == angel.CANDLES]


def test_friend_chart_comes_from_own_angel_not_owner_cache(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    fake_angel.candles = daily_rows(20, 100)
    client.post("/api/auth/login", json=OWNER)
    owner_view = client.get("/api/candles", params={"symbol": "RELIANCE", "range": "1m"}).json()
    assert owner_view["candles"][-1]["c"] == "100.00"
    with session_factory() as s:
        cached = {(r.token, r.interval) for r in s.scalars(select(CandleSeries))}
    assert ("2885", "1d") in cached

    # Angel now answers differently: the friend must see Angel's answer, not the cache
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json=FRIEND)
    fake_angel.candles = daily_rows(20, 200)
    before = len(candle_calls(fake_angel))
    view = client.get("/api/candles", params={"symbol": "RELIANCE", "range": "1m"}).json()
    assert view["candles"][-1]["c"] == "200.00"
    assert candle_calls(fake_angel)[before:] and set(candle_calls(fake_angel)[before:]) == {
        FRIEND_KEY
    }


def test_friend_chart_never_writes_the_cache(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    fake_angel.candles = daily_rows(20, 100)
    client.post("/api/auth/login", json=FRIEND)
    res = client.get("/api/candles", params={"symbol": "TCS", "interval": "1d", "range": "1y"})
    assert res.status_code == 200 and res.json()["candles"]
    with session_factory() as s:
        assert s.scalars(select(CandleSeries)).all() == []


def test_quotes_use_each_users_own_key(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=OWNER)
    client.get("/api/market/overview")
    owner_keys = {c.headers["X-PrivateKey"] for c in fake_angel.calls if c.url.path == angel.QUOTE}
    client.post("/api/auth/logout")
    fake_angel.calls.clear()
    client.post("/api/auth/login", json=FRIEND)
    client.get("/api/market/overview")
    friend_keys = {c.headers["X-PrivateKey"] for c in fake_angel.calls if c.url.path == angel.QUOTE}
    assert owner_keys == {API_KEY}
    assert friend_keys == {FRIEND_KEY}


def test_user_without_key_is_sent_back_to_login(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json=FRIEND)
    with session_factory() as s:
        s.execute(update(User).where(User.client_code == "FRIEND2").values(api_key_enc=None))
        s.commit()
    res = client.get("/api/candles", params={"symbol": "RELIANCE"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "angel_session_expired"


def test_key_refused_for_data_says_so_and_is_not_a_session_expiry(
    client: TestClient, fake_angel: FakeAngel
) -> None:
    client.post("/api/auth/login", json=FRIEND)
    fake_angel.key_refused_for_data = True
    res = client.get("/api/candles", params={"symbol": "RELIANCE"})
    assert res.status_code == 403
    err = res.json()["error"]
    assert err["code"] == "api_key_invalid"
    assert "Trading APIs" in err["message"]
    assert client.get("/api/auth/me").status_code == 200  # still signed in


def test_cron_uses_owners_stored_key_without_env(
    client: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    fake_angel.candles = daily_rows(5, 100)
    client.post("/api/auth/login", json=OWNER)  # moves the env key into the DB
    monkeypatch.delenv("ANGEL_API_KEY")
    fake_angel.calls.clear()
    res = client.post(
        "/api/cron/sync-batch", json={}, headers={"Authorization": f"Bearer {SECRET}"}
    )
    assert res.json()["status"] == "ok"
    assert set(candle_calls(fake_angel)) == {API_KEY}
