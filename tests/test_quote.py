import pytest
from fastapi.testclient import TestClient

from tests.conftest import FakeAngel

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}


@pytest.fixture
def logged_in(client: TestClient) -> TestClient:
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    return client


def test_quote_requires_login(client: TestClient) -> None:
    assert client.get("/api/quote", params={"symbol": "RELIANCE"}).status_code == 401


def test_quote_values(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    res = logged_in.get("/api/quote", params={"symbol": "reliance"})
    assert res.status_code == 200
    q = res.json()
    assert q["symbol"] == "RELIANCE"
    assert q["ltp"] == "1450.5"
    assert q["prev_close"] == "1430"
    assert q["change"] == "20.5"
    assert q["change_pct"] == "1.43"
    assert q["high"] == "1455.25"
    assert q["time_ist"].endswith("+05:30")
    sent = [c for c in fake_angel.calls if c.url.path.endswith("/quote")]
    assert b"2885" in sent[-1].content


def test_quote_negative_change(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.quote = {"ltp": 99, "open": 100, "high": 101, "low": 98, "close": 100}
    q = logged_in.get("/api/quote", params={"symbol": "RELIANCE"}).json()
    assert q["change"] == "-1"
    assert q["change_pct"] == "-1.00"


def test_quote_unknown_symbol(logged_in: TestClient) -> None:
    assert logged_in.get("/api/quote", params={"symbol": "XYZ"}).status_code == 404


def test_quote_session_expired(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.reject_candles = True
    res = logged_in.get("/api/quote", params={"symbol": "RELIANCE"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "angel_session_expired"


def test_quote_bad_number(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.quote = {"ltp": "n/a", "open": 1, "high": 1, "low": 1, "close": 1}
    assert logged_in.get("/api/quote", params={"symbol": "RELIANCE"}).status_code == 502


def test_quote_angel_down(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.down = True
    assert logged_in.get("/api/quote", params={"symbol": "RELIANCE"}).status_code == 502


def test_quote_angel_busy_keeps_session(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.busy = True
    res = logged_in.get("/api/quote", params={"symbol": "RELIANCE"})
    assert res.status_code == 429
    assert res.json()["error"]["code"] == "angel_busy"
    fake_angel.busy = False
    assert logged_in.get("/api/auth/me").status_code == 200
