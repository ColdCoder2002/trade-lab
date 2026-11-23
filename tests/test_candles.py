import itertools
from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend import candles
from backend.models import Candle
from tests.conftest import FakeAngel

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}


def row(d: date, close: float = 100.0) -> list[object]:
    return [f"{d.isoformat()}T00:00:00+05:30", 99.5, 101.25, 98.0, close, 12345]


def trading_days(start: date, end: date) -> list[date]:
    days, d = [], start
    while d <= end:
        if d.weekday() < 5:
            days.append(d)
        d += timedelta(days=1)
    return days


@pytest.fixture
def logged_in(client: TestClient) -> TestClient:
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    return client


def test_parse_row_keeps_decimals_and_ist_day() -> None:
    r = candles.parse_row(["2024-03-01T00:00:00+05:30", 2450.1, 2460.55, 2440, 2455.35, 99])
    assert r["day"] == date(2024, 3, 1)
    assert r["close"] == Decimal("2455.35")
    assert r["low"] == Decimal("2440")
    assert r["volume"] == 99


def test_chunks_cover_range_without_gaps() -> None:
    start, end = date(2021, 11, 23), date(2026, 11, 23)
    parts = candles.chunks(start, end)
    assert parts[0][0] == start and parts[-1][1] == end
    for (_, b), (c, _) in itertools.pairwise(parts):
        assert c == b + timedelta(days=1)
    assert all((b - a).days < 2000 for a, b in parts)


def test_sync_requires_login(client: TestClient) -> None:
    assert client.post("/api/candles/sync", json={"symbol": "RELIANCE"}).status_code == 401
    assert client.get("/api/candles", params={"symbol": "RELIANCE"}).status_code == 401


def test_unknown_symbol(logged_in: TestClient) -> None:
    res = logged_in.get("/api/candles", params={"symbol": "NOPE"})
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "unknown_symbol"


def test_full_then_incremental_sync(
    logged_in: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    today = date.today()
    days = trading_days(today - timedelta(days=5 * 365 + 10), today)
    fake_angel.candles = [row(d) for d in days]

    res = logged_in.post("/api/candles/sync", json={"symbol": "reliance"})
    assert res.status_code == 200
    body = res.json()
    in_range = [d for d in days if d >= today.replace(year=today.year - 5)]
    assert body["fetched"] == len(in_range)
    assert body["last"] == days[-1].isoformat()

    calls = len(fake_angel.calls)
    fake_angel.candles[-1] = row(days[-1], close=111.11)
    res = logged_in.post("/api/candles/sync", json={"symbol": "RELIANCE"})
    assert res.json()["fetched"] == 1
    assert len(fake_angel.calls) == calls + 1

    with session_factory() as s:
        assert s.scalar(select(func.count()).select_from(Candle)) == len(in_range)
        last = s.scalars(select(Candle).order_by(Candle.day.desc())).first()
        assert last is not None and last.close == Decimal("111.11")

    data = logged_in.get("/api/candles", params={"symbol": "RELIANCE"}).json()
    assert data["symbol"] == "RELIANCE"
    assert len(data["candles"]) == len(in_range)
    assert data["candles"][0]["time"] < data["candles"][-1]["time"]
    assert data["candles"][-1]["close"] == "111.11"
    assert data["candles"][-1]["high"] == "101.25"


def test_angel_session_expired(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.reject_candles = True
    res = logged_in.post("/api/candles/sync", json={"symbol": "RELIANCE"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "angel_session_expired"


def test_angel_down_during_sync(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.down = True
    res = logged_in.post("/api/candles/sync", json={"symbol": "RELIANCE"})
    assert res.status_code == 502


def test_resync_refreshes_last_stored_day(
    logged_in: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    """A partial candle stored during market hours must be corrected on the next sync."""
    today = date.today()
    days = trading_days(today - timedelta(days=20), today)
    fake_angel.candles = [row(d) for d in days]
    logged_in.post("/api/candles/sync", json={"symbol": "RELIANCE"})
    fake_angel.candles[-1] = row(days[-1], close=222.22)
    res = logged_in.post("/api/candles/sync", json={"symbol": "RELIANCE"})
    assert res.json()["fetched"] == 1
    with session_factory() as s:
        last = s.scalars(select(Candle).order_by(Candle.day.desc())).first()
        assert last is not None and last.close == Decimal("222.22")
