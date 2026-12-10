"""5-minute candles: the 1D view shows one session, other 5m charts the last few sessions."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from backend.api.routes.market import FIVE_M_SESSIONS, session_day
from backend.services import holidays
from tests.conftest import FakeAngel

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}


def sessions(n: int) -> list[date]:
    d = session_day(datetime.now(ZoneInfo("Asia/Kolkata")))
    out = [d]
    while len(out) < n:
        d = holidays.previous_trading_day(d)
        out.append(d)
    return sorted(out)


def rows(days: list[date]) -> list[list[object]]:
    return [[f"{d.isoformat()}T09:15:00+05:30", 100, 101, 99, 100, 10] for d in days]


def days_of(res: dict[str, object]) -> set[str]:
    candles = res["candles"]
    assert isinstance(candles, list)
    return {
        datetime.fromtimestamp(c["t"], ZoneInfo("Asia/Kolkata")).date().isoformat() for c in candles
    }


def test_5m_chart_shows_the_last_sessions(client: TestClient, fake_angel: FakeAngel) -> None:
    all_days = sessions(FIVE_M_SESSIONS + 3)
    fake_angel.candles = rows(all_days)
    client.post("/api/auth/login", json=OWNER)

    week = client.get(
        "/api/candles", params={"symbol": "RELIANCE", "interval": "5m", "range": "1w"}
    ).json()
    assert days_of(week) == {d.isoformat() for d in all_days[-FIVE_M_SESSIONS:]}
    assert week["range"] == "1w"

    one = client.get(
        "/api/candles", params={"symbol": "RELIANCE", "interval": "5m", "range": "1d"}
    ).json()
    assert days_of(one) == {all_days[-1].isoformat()}
