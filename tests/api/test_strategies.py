from fastapi.testclient import TestClient

from backend.analytics.strategy import library
from backend.analytics.strategy.schema import Strategy
from tests.conftest import FakeAngel
from tests.helpers import OWNER, trading_rows


def test_requires_login(client: TestClient) -> None:
    assert client.get("/api/strategies/defaults").status_code == 401
    res = client.get("/api/strategies/signals", params={"id": "rsi-30-70", "symbol": "RELIANCE"})
    assert res.status_code == 401


def test_defaults_list(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.get("/api/strategies/defaults")
    assert res.status_code == 200
    body = res.json()
    assert len(body) == len(library.defaults())
    # what the API returns is valid strategy JSON again (users will clone these)
    for raw in body:
        Strategy.model_validate(raw)
    golden = next(s for s in body if s["id"] == "sma-50-200-cross")
    assert golden["entry"]["op"] == "crosses_above"


def test_signals_preview(client: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.candles = trading_rows(300)
    client.post("/api/auth/login", json=OWNER)
    assert client.get("/api/candles", params={"symbol": "RELIANCE"}).status_code == 200
    res = client.get(
        "/api/strategies/signals", params={"id": "ema-20-50-cross", "symbol": "RELIANCE"}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["symbol"] == "RELIANCE" and body["timeframe"] == "1D"
    assert body["bars"] == 300
    assert body["entries"] >= 1 and body["exits"] >= 1
    times = [s["t"] for s in body["recent"]]
    assert times == sorted(times)
    assert {s["kind"] for s in body["recent"]} == {"entry", "exit"}

    weekly = client.get(
        "/api/strategies/signals",
        params={"id": "sma-50-200-cross", "symbol": "RELIANCE", "timeframe": "1W"},
    )
    assert weekly.status_code == 200
    assert weekly.json()["bars"] < 80


def test_signals_errors(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    get = client.get
    missing = get("/api/strategies/signals", params={"id": "nope", "symbol": "RELIANCE"})
    assert missing.status_code == 404
    wrong_tf = get(
        "/api/strategies/signals",
        params={"id": "orb-15-long", "symbol": "RELIANCE", "timeframe": "1D"},
    )
    assert wrong_tf.status_code == 422
    no_data = get("/api/strategies/signals", params={"id": "rsi-30-70", "symbol": "RELIANCE"})
    assert no_data.status_code == 409
    bad_tf = get(
        "/api/strategies/signals",
        params={"id": "rsi-30-70", "symbol": "RELIANCE", "timeframe": "5m"},
    )
    assert bad_tf.status_code == 422


def test_indicator_catalogue(client: TestClient) -> None:
    assert client.get("/api/strategies/indicators").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    body = client.get("/api/strategies/indicators").json()
    by_name = {i["name"]: i for i in body}
    assert len(body) == 34
    assert by_name["ema"]["params"] == [
        {"name": "period", "default": 20, "lo": 1, "hi": 500, "integer": True}
    ]
    assert by_name["vwap"]["intraday_only"] and by_name["macd"]["outputs"] == [
        "macd",
        "signal",
        "hist",
    ]


def test_bad_custom_rule_message(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    strategy = {
        "id": "bad-one",
        "name": "Bad",
        "category": "custom",
        "timeframes": ["1D"],
        "entry": {"op": "gt", "left": {"kind": "price"}, "right": {"kind": "ind", "name": "nope"}},
        "exit": {"op": "lt", "left": {"kind": "price"}, "right": {"kind": "value", "value": 1}},
    }
    res = client.post("/api/backtests", json={"strategy": strategy, "symbol": "RELIANCE"})
    assert res.status_code == 422
    assert "unknown indicator" in res.json()["error"]["message"].lower()
