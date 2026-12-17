from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.api.routes import multi as multi_route
from backend.services import daily_cap
from tests.conftest import FakeAngel
from tests.helpers import OWNER, trading_rows

URL = "/api/backtests/multi"


def setup(client: TestClient, fake: FakeAngel) -> None:
    fake.candles = trading_rows(300)
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    # opening a backtest downloads and stores RELIANCE; TCS stays unstored
    body = {"symbol": "RELIANCE", "period": "max", "strategy_id": "rsi-30-70"}
    assert client.post("/api/backtests", json=body).status_code == 200


def post(client: TestClient, **body: Any) -> Any:
    base = {"strategy_id": "rsi-30-70", "symbols": ["RELIANCE"], "period": "max"}
    return client.post(URL, json=base | body)


def test_requires_login(client: TestClient) -> None:
    assert post(client).status_code == 401


def test_runs_stored_stocks_and_skips_the_rest(client: TestClient, fake_angel: FakeAngel) -> None:
    setup(client, fake_angel)
    calls = len(fake_angel.calls)
    res = post(
        client,
        symbols=["reliance", "TCS", "NIFTY50", "NOPE", "RELIANCE"],
        capital_per_stock="25000",
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(fake_angel.calls) == calls  # stored data only, never Angel
    assert [s["symbol"] for s in body["stocks"]] == ["RELIANCE"]
    skipped = {s["symbol"]: s["reason"] for s in body["skipped"]}
    assert set(skipped) == {"TCS", "NIFTY50", "NOPE"} and "not stored" in skipped["TCS"]
    stock = body["stocks"][0]
    assert stock["industry"] == "Oil Gas" and stock["buy_hold_pct"] is not None
    assert len(stock["trades"]) >= stock["row"]["trades"] >= 1
    first_t, first_v = stock["equity"][0]
    assert first_t >= stock["start_t"] and 0.9 < first_v < 1.1
    assert stock["row"]["stop_loss"] is None  # pure rules unless asked


def test_strategy_risk_and_limits(client: TestClient, fake_angel: FakeAngel) -> None:
    setup(client, fake_angel)
    risky = post(client, use_strategy_risk=True).json()["stocks"][0]["row"]
    assert risky["stop_loss"] is not None  # RSI 30/70 has its own stop
    assert post(client, symbols=[f"S{i}" for i in range(26)]).status_code == 422
    assert post(client, strategy_id="nope").status_code == 404
    assert post(client, strategy_id="orb-15-long").status_code == 422  # intraday only
    assert post(client, timeframe="15m").status_code == 422  # daily / weekly only


def test_price_range_and_split_flags(client: TestClient, fake_angel: FakeAngel) -> None:
    setup(client, fake_angel)
    stock = post(client).json()["stocks"][0]
    assert 0 < float(stock["price_min"]) <= float(stock["price_max"])
    assert stock["splits"] == []


def test_members_at(client: TestClient, fake_angel: FakeAngel) -> None:
    setup(client, fake_angel)
    now = client.get("/api/indices/NIFTY50/members-at?day=2015-01-01").json()
    assert now["dated"] is False and set(now["symbols"]) == {"RELIANCE", "TCS"}
    assert client.get("/api/indices/NOPE/members-at?day=2015-01-01").status_code == 404


def test_daily_stock_limit(
    client: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup(client, fake_angel)
    monkeypatch.setattr(multi_route, "DAILY_STOCKS", 30)
    batch = ["RELIANCE"] + [f"S{i}" for i in range(24)]
    assert post(client, symbols=batch).status_code == 200  # 25 of 30 used
    assert post(client, symbols=["RELIANCE", "TCS"]).status_code == 200  # 27
    over = post(client, symbols=batch)
    assert over.status_code == 403 and over.json()["error"]["code"] == "daily_limit"
    assert "3 left" in over.json()["error"]["message"]
    assert post(client, symbols=["RELIANCE", "TCS", "S1"]).status_code == 200  # exactly 30
    assert post(client).status_code == 403


def test_cap_starts_again_each_day(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        assert daily_cap.take(db, "multi", 1, date(2026, 12, 17), 900, 1000)
        assert not daily_cap.take(db, "multi", 1, date(2026, 12, 17), 101, 1000)
        assert daily_cap.used(db, "multi", 1, date(2026, 12, 17)) == 900
        assert daily_cap.used(db, "multi", 2, date(2026, 12, 17)) == 0  # each user their own
        assert daily_cap.take(db, "multi", 1, date(2026, 12, 18), 1000, 1000)
