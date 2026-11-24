from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient

from tests.conftest import FakeAngel
from tests.helpers import OWNER, trading_rows

URL = "/api/backtests/scan"
IDS = ["ema-20-50-cross", "rsi-30-70", "volume-breakout"]


def login(client: TestClient, fake: FakeAngel, rows: int = 300) -> None:
    fake.candles = trading_rows(rows)
    assert client.post("/api/auth/login", json=OWNER).status_code == 200


def post(client: TestClient, **body: Any) -> Any:
    base = {"symbol": "RELIANCE", "period": "max", "strategy_ids": IDS}
    return client.post(URL, json=base | body)


def test_requires_login(client: TestClient) -> None:
    assert post(client).status_code == 401


def test_scans_a_batch(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    res = post(client, capital="100000")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["product"] == "CNC" and body["bars"] == 300
    assert [r["strategy_id"] for r in body["rows"]] == IDS
    assert body["buy_hold"] is not None and Decimal(body["buy_hold"]["max_drawdown_pct"]) >= 0
    for r in body["rows"]:
        assert r["trades"] == r["wins"] + r["losses"]
        assert sum(r["exit_reasons"].values()) == r["trades"]
        assert r["train_return_pct"] is not None and r["test_return_pct"] is not None
        assert Decimal(r["worst_pct"]) <= Decimal(r["best_pct"])
        if r["trades"]:
            h = r["hold"]
            assert h["min_bars"] <= Decimal(h["avg_bars"]) <= h["max_bars"]
    # like the form: no stop, target or trailing unless the user switches them on
    assert all(r["stop_loss"] is None and r["trailing"] is None for r in body["rows"])


def test_matches_a_single_backtest(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    row = post(client, strategy_ids=["volume-breakout"]).json()["rows"][0]
    one = client.post(
        "/api/backtests",
        json={
            "symbol": "RELIANCE",
            "period": "max",
            "strategy_id": "volume-breakout",
            "sizing": {"compounding": False},
            "stop_loss": None,
            "target": None,
            "trailing": None,
            "breakeven": None,
        },
    ).json()["summary"]
    assert row["return_pct"] == one["return_pct"] and row["trades"] == one["stats"]["trades"]


def test_intraday_has_no_buy_hold(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    body = post(client, timeframe="15m", strategy_ids=["orb-15-long"]).json()
    assert body["product"] == "MIS" and body["buy_hold"] is None


def test_bad_batches(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    assert post(client, strategy_ids=["nope"]).status_code == 404
    assert post(client, strategy_ids=["orb-15-long"]).status_code == 422  # 15m only
    assert post(client, strategy_ids=IDS * 5).status_code == 200  # duplicates dropped
    assert post(client, strategy_ids=[f"x{i}x" for i in range(13)]).status_code == 422
    assert post(client, strategy_ids=[]).status_code == 422
    assert post(client, broker="nobody").status_code == 422
