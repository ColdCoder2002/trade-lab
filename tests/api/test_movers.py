"""Market movers: a whole universe's live quotes with volume and 52-week range."""

import pytest
from fastapi.testclient import TestClient

from tests.conftest import FakeAngel

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}


@pytest.fixture
def logged_in(client: TestClient) -> TestClient:
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    return client


def test_movers_need_login_and_a_known_universe(client: TestClient) -> None:
    assert client.get("/api/market/movers?universe=large").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    assert client.get("/api/market/movers?universe=giant").status_code == 422


def test_large_caps_with_volume_and_52_week_range(
    logged_in: TestClient, fake_angel: FakeAngel
) -> None:
    fake_angel.quotes["2885"] = {
        "ltp": 110, "open": 100, "high": 111, "low": 99, "close": 100,
        "tradeVolume": 1234567, "52WeekHigh": 120.5, "52WeekLow": 80,
    }  # fmt: skip
    fake_angel.quotes["11536"] = {"ltp": 95, "open": 100, "high": 101, "low": 94, "close": 100}
    body = logged_in.get("/api/market/movers?universe=large").json()
    assert body["universe"] == "large"
    by = {r["symbol"]: r for r in body["rows"]}
    assert set(by) == {"RELIANCE", "TCS"}  # Nifty 50 members (Next 50 empty here)
    rel = by["RELIANCE"]
    assert (rel["change_pct"], rel["volume"], rel["high52"], rel["low52"]) == (
        "10.00",
        1234567,
        "120.5",
        "80",
    )
    assert by["TCS"]["change_pct"] == "-5.00" and by["TCS"]["volume"] == 0
    assert by["TCS"]["high52"] is None
    # for live ticks in the browser
    assert (rel["token"], rel["prev_close"]) == ("2885", "100")
    modes = {c.content.decode().count('"FULL"') for c in fake_angel.calls if b"mode" in c.content}
    assert modes == {1}


def test_universe_without_members_is_empty_without_calling_angel(
    logged_in: TestClient, fake_angel: FakeAngel
) -> None:
    before = len(fake_angel.calls)
    assert logged_in.get("/api/market/movers?universe=small").json()["rows"] == []
    assert len(fake_angel.calls) == before
