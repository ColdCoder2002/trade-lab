from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import CandleSeries
from backend.services import candles, series
from tests.conftest import FakeAngel

IST = ZoneInfo("Asia/Kolkata")
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
RIL = "2885"


def trading_days(start: date, end: date) -> list[date]:
    days, d = [], start
    while d <= end:
        if d.weekday() < 5:
            days.append(d)
        d += timedelta(days=1)
    return days


def daily_row(d: date, close: float = 100.0) -> list[object]:
    return [f"{d.isoformat()}T00:00:00+05:30", 99.5, 101.25, 98.0, close, 12345]


def intraday_rows(days: list[date], minutes: int) -> list[list[object]]:
    out: list[list[object]] = []
    for d in days:
        t = datetime(d.year, d.month, d.day, 9, 15)
        end = datetime(d.year, d.month, d.day, 15, 30)
        while t < end:
            out.append([t.strftime("%Y-%m-%dT%H:%M:00+05:30"), 100, 101, 99, 100.5, 10])
            t += timedelta(minutes=minutes)
    return out


@pytest.fixture
def logged_in(client: TestClient) -> TestClient:
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    return client


def fill(fake: FakeAngel, today: date, days_back: int = 30) -> list[date]:
    days = trading_days(today - timedelta(days=days_back), today - timedelta(days=1))
    fake.by_series[(RIL, "ONE_DAY")] = [daily_row(d) for d in days]
    fake.by_series[(RIL, "ONE_HOUR")] = intraday_rows(days, 60)
    fake.by_series[(RIL, "FIFTEEN_MINUTE")] = intraday_rows(days, 15)
    fake.by_series[(RIL, "FIVE_MINUTE")] = intraday_rows([*days, today], 5)
    return days


def test_chunks_respect_angel_limits() -> None:
    parts = candles.chunks(date(2021, 1, 1), date(2026, 1, 1), 395)
    assert parts[0][0] == date(2021, 1, 1) and parts[-1][1] == date(2026, 1, 1)
    assert all((b - a).days < 395 for a, b in parts)
    assert all(parts[i][1] + timedelta(days=1) == parts[i + 1][0] for i in range(len(parts) - 1))


def test_requires_login(client: TestClient) -> None:
    assert client.get("/api/candles", params={"symbol": "RELIANCE"}).status_code == 401


def test_unknown_symbol(logged_in: TestClient) -> None:
    res = logged_in.get("/api/candles", params={"symbol": "NOPE"})
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "unknown_symbol"


def test_bad_interval(logged_in: TestClient) -> None:
    res = logged_in.get("/api/candles", params={"symbol": "RELIANCE", "interval": "8h"})
    assert res.status_code == 422


def test_first_view_fills_all_series_then_reads_from_db(
    logged_in: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    days = fill(fake_angel, date.today())
    res = logged_in.get(
        "/api/candles", params={"symbol": "reliance", "interval": "1d", "range": "1y"}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["symbol"] == "RELIANCE" and body["interval"] == "1d"
    assert len(body["candles"]) == len(days)
    assert body["candles"][-1]["c"] == "100.00" and body["candles"][-1]["h"] == "101.25"
    with session_factory() as s:
        assert {r.interval for r in s.query(CandleSeries)} == {"1d", "1h", "15m"}

    calls = len(fake_angel.calls)
    weekly = logged_in.get(
        "/api/candles", params={"symbol": "RELIANCE", "interval": "1w", "range": "all"}
    ).json()
    assert 4 <= len(weekly["candles"]) <= 7
    assert len(fake_angel.calls) == calls  # served from the DB


def test_intraday_intervals(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    days = fill(fake_angel, date.today(), days_back=10)

    def get(interval: str) -> list[dict[str, Any]]:
        params = {"symbol": "RELIANCE", "interval": interval, "range": "1m"}
        out: list[dict[str, Any]] = logged_in.get("/api/candles", params=params).json()["candles"]
        return out

    assert len(get("15m")) == 25 * len(days)
    assert len(get("1h")) == 7 * len(days)
    two = get("2h")
    assert len(two) == 4 * len(days)
    times = {series.ist(c["t"]).strftime("%H:%M") for c in get("4h")}
    assert times == {"09:15", "13:15"}
    assert two[0]["v"] == 20  # two 1h candles of volume 10


def test_one_day_range_uses_live_5m(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fill(fake_angel, date.today(), days_back=10)
    res = logged_in.get("/api/candles", params={"symbol": "RELIANCE", "range": "1d"})
    body = res.json()
    assert body["interval"] == "5m"
    assert 0 < len(body["candles"]) <= 75
    assert len({series.ist(c["t"]).date() for c in body["candles"]}) == 1


def test_sync_is_incremental_and_corrects_last_day(
    fake_angel: FakeAngel, session_factory: sessionmaker[Session], client: TestClient
) -> None:
    from backend.integrations.angel import AngelClient

    today = date.today()
    days = fill(fake_angel, today, days_back=20)
    import httpx

    http = httpx.Client(
        base_url="https://angel.test", transport=httpx.MockTransport(fake_angel.handler)
    )
    c = AngelClient("test-api-key", "jwt", http=http, sleep=lambda _: None)
    with session_factory() as s:
        first = candles.sync_instrument(s, c, RIL, today)
        assert first.daily == len(days) and first.first == days[0]
        fake_angel.by_series[(RIL, "ONE_DAY")][-1] = daily_row(days[-1], close=222.22)
        calls = len(fake_angel.calls)
        again = candles.sync_instrument(s, c, RIL, today)
        assert len(fake_angel.calls) == calls + 2  # 1d + 15m; 1h is rebuilt from 15m
        assert again.daily == 1
        assert str(candles.daily_bars(s, RIL)[-1].close) == "222.22"
        hourly = candles.load(s, RIL, "1h") or []
        assert len(hourly) == 7 * len(days)


def test_old_intraday_is_trimmed(
    fake_angel: FakeAngel, session_factory: sessionmaker[Session], client: TestClient
) -> None:
    import httpx

    from backend.integrations.angel import AngelClient

    today = date.today()
    old = trading_days(today - timedelta(days=400), today - timedelta(days=380))
    fake_angel.by_series[(RIL, "FIFTEEN_MINUTE")] = intraday_rows(old, 15)
    http = httpx.Client(
        base_url="https://angel.test", transport=httpx.MockTransport(fake_angel.handler)
    )
    c = AngelClient("test-api-key", "jwt", http=http, sleep=lambda _: None)
    with session_factory() as s:
        # the 6-month window never even asks for these days
        candles.sync_interval(s, c, RIL, "15m", today)
        assert candles.load(s, RIL, "15m") is None


def test_angel_session_expired(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.reject_candles = True
    res = logged_in.get("/api/candles", params={"symbol": "RELIANCE"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "angel_session_expired"


def test_angel_down(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.down = True
    assert logged_in.get("/api/candles", params={"symbol": "RELIANCE"}).status_code == 502


def _client(fake: FakeAngel) -> Any:
    import httpx

    from backend.integrations.angel import AngelClient

    http = httpx.Client(base_url="https://angel.test", transport=httpx.MockTransport(fake.handler))
    return AngelClient("test-api-key", "jwt", http=http, sleep=lambda _: None)


def test_daily_history_backfills_once_to_15_years(
    fake_angel: FakeAngel, session_factory: sessionmaker[Session], client: TestClient
) -> None:
    today = date.today()
    days = trading_days(today - timedelta(days=15 * 365), today - timedelta(days=1))
    fake_angel.by_series[(RIL, "ONE_DAY")] = [daily_row(d) for d in days]
    recent = [d for d in days if d >= today - timedelta(days=5 * 366)]
    with session_factory() as s:
        # a series stored under the old 5-year window, before the backfill marker existed
        candles.save(s, RIL, "1d", [series.parse_angel_row(daily_row(d)) for d in recent])
        s.commit()
        candles.sync_interval(s, _client(fake_angel), RIL, "1d", today)
        bars = candles.load(s, RIL, "1d") or []
        assert series.ist(bars[0].ts).date() == days[0]
        assert len(bars) == len(days)
        calls = len(fake_angel.calls)
        candles.sync_interval(s, _client(fake_angel), RIL, "1d", today)
        assert len(fake_angel.calls) == calls + 1  # only the newest day again


def test_newly_listed_stock_is_not_refetched(
    fake_angel: FakeAngel, session_factory: sessionmaker[Session], client: TestClient
) -> None:
    today = date.today()
    days = trading_days(today - timedelta(days=200), today - timedelta(days=1))
    fake_angel.by_series[(RIL, "ONE_DAY")] = [daily_row(d) for d in days]
    with session_factory() as s:
        candles.sync_interval(s, _client(fake_angel), RIL, "1d", today)
        calls = len(fake_angel.calls)
        candles.sync_interval(s, _client(fake_angel), RIL, "1d", today)
        assert len(fake_angel.calls) == calls + 1


def test_view_only_mode_serves_without_saving(
    logged_in: TestClient,
    fake_angel: FakeAngel,
    session_factory: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from backend.services import storage

    fill(fake_angel, date.today())
    monkeypatch.setattr(storage, "view_only", lambda db: True)
    res = logged_in.get("/api/candles", params={"symbol": "RELIANCE"})
    assert res.status_code == 200 and res.json()["candles"]
    with session_factory() as s:
        assert s.query(CandleSeries).count() == 0


def test_not_fresh_until_long_daily_history_is_fetched(
    session_factory: sessionmaker[Session],
) -> None:
    day = date(2026, 11, 23)
    ts = int(datetime(2026, 11, 23, 9, 15, tzinfo=ZoneInfo("Asia/Kolkata")).timestamp())
    bar = series.Bar(ts, 100, 101, 99, 100, 10)
    five_years_ago = int(datetime(2021, 11, 12, tzinfo=ZoneInfo("Asia/Kolkata")).timestamp())
    with session_factory() as db:
        candles.save(db, "1", "15m", [bar])
        candles.save(db, "1", "1d", [series.Bar(five_years_ago, 1, 1, 1, 1, 1), bar])
        db.flush()
        assert not candles.is_fresh(db, "1", day)  # 5y stored, 15y wanted: sync it again
        db.get(CandleSeries, ("1", "1d")).fetched_from = candles._cutoff(  # type: ignore[union-attr]
            candles.STORED["1d"], day
        )
        assert candles.is_fresh(db, "1", day)
