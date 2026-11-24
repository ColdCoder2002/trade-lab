from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient

from backend.analytics.strategy.library import cross_down, cross_up, ind, px
from tests.conftest import FakeAngel
from tests.helpers import OWNER, trading_rows

URL = "/api/backtests"


def login(client: TestClient, fake: FakeAngel, rows: int = 300) -> None:
    fake.candles = trading_rows(rows)
    assert client.post("/api/auth/login", json=OWNER).status_code == 200


def post(client: TestClient, **body: Any) -> Any:
    return client.post(URL, json={"symbol": "RELIANCE", "period": "max"} | body)


def test_requires_login(client: TestClient) -> None:
    assert post(client, strategy_id="ema-20-50-cross").status_code == 401
    assert client.get(f"{URL}/options").status_code == 401


def test_runs_a_builtin_strategy(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    res = post(client, strategy_id="ema-20-50-cross", capital="100000")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["symbol"] == "RELIANCE" and body["product"] == "CNC" and body["bars"] == 300
    s = body["summary"]
    assert s["capital"] == "100000" and s["stats"]["trades"] >= 1
    # final equity = capital + net P&L; gross = net + charges
    assert Decimal(s["final_equity"]) == Decimal(s["capital"]) + Decimal(s["net_pnl"])
    assert Decimal(s["gross_pnl"]) == Decimal(s["net_pnl"]) + Decimal(s["charges"]["total"])
    for t in body["trades"]:
        assert t["entry_t"] <= t["exit_t"]
        assert Decimal(t["net_pnl"]) == Decimal(t["gross_pnl"]) - Decimal(t["charges"])
        assert t["charges_detail"]["total"] == t["charges"]
        assert t["days_held"] == (t["exit_t"] - t["entry_t"]) // 86400
        assert t["entry_reasons"][0].startswith("Signal on the close")
        assert any("EMA(20) crossed above EMA(50)" in line for line in t["entry_reasons"])
        assert t["exit_reasons"]
    assert body["equity"][0]["t"] == body["start_t"] and body["equity"][-1]["t"] == body["end_t"]
    assert body["buy_hold_pct"] is not None
    assert body["settings"]["stop_loss"] is None  # this strategy has no default stop


def test_strategy_defaults_and_overrides(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    used = post(client, strategy_id="volume-breakout").json()["settings"]
    assert used["trailing"]["kind"] == "atr" and used["stop_loss"]["kind"] == "atr"
    off = post(client, strategy_id="volume-breakout", trailing=None).json()["settings"]
    assert off["trailing"] is None and off["stop_loss"] is not None
    mine = post(client, strategy_id="ema-20-50-cross", stop_loss={"kind": "pct", "value": 4})
    assert mine.json()["settings"]["stop_loss"] == {"kind": "pct", "value": 4.0, "atr_period": 14}


def test_custom_strategy(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    sma = ind("sma", period=10)
    strategy = {
        "id": "my-sma-10",
        "name": "Close vs SMA 10",
        "category": "trend",
        "timeframes": ["1D"],
        "entry": cross_up(px(), sma),
        "exit": cross_down(px(), sma),
    }
    res = post(client, strategy=strategy, train_test=True, accuracy="precise")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["strategy"]["id"] == "my-sma-10"
    assert body["train"] is not None and body["test"] is not None and body["split_t"]


def test_bad_requests(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    assert post(client).status_code == 422  # no strategy
    sid = "ema-20-50-cross"
    assert post(client, strategy_id=sid, strategy={"id": "x"}).status_code == 422
    assert post(client, strategy_id="nope").status_code == 404
    wrong_tf = post(client, strategy_id="orb-15-long", timeframe="1D")
    assert wrong_tf.status_code == 422 and "15m" in wrong_tf.json()["error"]["message"]
    risky = post(client, strategy_id=sid, sizing={"mode": "risk", "value": 1})
    assert risky.status_code == 422 and "stop-loss" in risky.json()["error"]["message"]
    assert post(client, strategy_id=sid, broker="nope").status_code == 422
    assert post(client, strategy_id=sid, symbol="NOPE").status_code == 404


def test_not_enough_data(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel, rows=10)
    res = post(client, strategy_id="ema-20-50-cross")
    assert res.status_code == 409 and res.json()["error"]["code"] == "not_enough_data"


def test_options(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    body = client.get(f"{URL}/options").json()
    assert body["default_broker"] == "angel_one" and len(body["brokers"]) == 6
    assert body["stop_loss"] == {"kind": "pct", "value": 4.0, "atr_period": 14}
    assert body["trailing"] == {
        "kind": "atr",
        "value": 3.0,
        "atr_period": 14,
        "activation_pct": 5.0,
        "basis": "high",
    }
    assert body["capital"] == "1000000"


def test_tax_estimate(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    body = post(client, strategy_id="ema-20-50-cross", capital="100000", slab_pct="20").json()
    tax = body["tax"]
    assert tax["slab_pct"] == "20"
    assert Decimal(tax["total"]) == sum(Decimal(y["total"]) for y in tax["years"])
    assert Decimal(tax["after_tax_pnl"]) == Decimal(body["summary"]["net_pnl"]) - Decimal(
        tax["total"]
    )
    assert all(y["fy"][4] == "-" for y in tax["years"])
    assert post(client, strategy_id="ema-20-50-cross", slab_pct="60").status_code == 422
