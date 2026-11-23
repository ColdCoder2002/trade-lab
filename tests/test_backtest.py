from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from backend.analytics import backtest as bt
from tests.conftest import FakeAngel

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}

# Hand-checked example: fast=2, slow=3, capital 1000.
CLOSES = [10, 10, 10, 9, 8, 8, 12, 13, 14, 10, 6, 5]
OPENS = [10, 10, 10, 10, 9, 8, 9, 12, 13, 14, 10, 6]
START = date(2024, 1, 1)


def bars() -> list[bt.Bar]:
    return [
        bt.Bar(START + timedelta(days=i), Decimal(o), Decimal(c))
        for i, (o, c) in enumerate(zip(OPENS, CLOSES, strict=True))
    ]


def test_ema_seeded_with_sma() -> None:
    assert bt.ema([Decimal(x) for x in [1, 2, 3, 4, 5]], 3) == [
        None,
        None,
        Decimal(2),
        Decimal(3),
        Decimal(4),
    ]
    assert bt.ema([Decimal(1)], 3) == [None]


def test_ema_values_by_hand() -> None:
    r = bt.run(bars(), fast=2, slow=3, capital=Decimal(1000))
    fast, slow = r.fast[3], r.slow[3]
    assert fast is not None and slow is not None
    assert fast.quantize(Decimal("0.001")) == Decimal("9.333")  # (9-10)*2/3 + 10
    assert slow == Decimal("9.5")  # (9-10)*0.5 + 10


def test_trade_fills_next_open_no_lookahead() -> None:
    r = bt.run(bars(), fast=2, slow=3, capital=Decimal(1000))
    assert len(r.trades) == 1
    t = r.trades[0]
    # cross up at day 6 close -> buy day 7 open (12); cross down day 9 -> sell day 10 open (10)
    assert (t.entry_day, t.entry_price) == (START + timedelta(days=7), Decimal(12))
    assert (t.exit_day, t.exit_price) == (START + timedelta(days=10), Decimal(10))
    assert t.qty == 83  # 1000 // 12
    assert t.pnl == Decimal("-166.00")
    assert t.pnl_pct == Decimal("-16.67")
    assert not t.is_open


def test_summary_metrics_by_hand() -> None:
    r = bt.run(bars(), fast=2, slow=3, capital=Decimal(1000))
    assert r.final_equity == Decimal("834.00")  # 4 cash + 83 * 10
    assert r.total_return_pct == Decimal("-16.60")
    assert r.max_drawdown_pct == Decimal("28.47")  # peak 1166 -> 834
    assert r.win_rate_pct == Decimal("0.00")
    assert r.buy_hold_return_pct == Decimal("-50.00")  # 100 shares, 10 -> 5


def test_open_trade_marked_to_last_close() -> None:
    closes = [10, 10, 10, 9, 8, 8, 12, 13, 14, 15]
    opens = [10, 10, 10, 10, 9, 8, 9, 12, 13, 14]
    b = [
        bt.Bar(START + timedelta(days=i), Decimal(o), Decimal(c))
        for i, (o, c) in enumerate(zip(opens, closes, strict=True))
    ]
    r = bt.run(b, fast=2, slow=3, capital=Decimal(1000))
    assert len(r.trades) == 1 and r.trades[0].is_open
    assert r.trades[0].exit_price == Decimal(15)
    assert r.final_equity == Decimal("1249.00")  # 4 + 83 * 15
    assert r.win_rate_pct == Decimal("0")  # no closed trades


def test_drawdown_and_cagr_helpers() -> None:
    assert bt.max_drawdown_pct([Decimal(100), Decimal(120), Decimal(90), Decimal(130)]) == Decimal(
        "25.00"
    )
    # 100 -> 121 over ~2 years is ~10% a year (2020 is a leap year, so 9.99)
    cagr = bt.cagr_pct(Decimal(100), Decimal(121), date(2020, 1, 1), date(2022, 1, 1))
    assert abs(cagr - Decimal(10)) <= Decimal("0.02")
    assert bt.cagr_pct(Decimal(100), Decimal(100), date(2020, 1, 1), date(2020, 1, 1)) == Decimal(0)


def test_fast_must_be_shorter() -> None:
    with pytest.raises(ValueError):
        bt.run(bars(), fast=5, slow=5)


def _trading_rows(n: int) -> list[list[object]]:
    out: list[list[object]] = []
    d, i = date.today() - timedelta(days=int(n * 1.5)), 0
    while len(out) < n:
        if d.weekday() < 5:
            price = 100 + (i % 40) - 20 if (i // 40) % 2 else 100 - (i % 40) + 20
            out.append(
                [f"{d.isoformat()}T00:00:00+05:30", price, price + 1, price - 1, price, 1000]
            )
            i += 1
        d += timedelta(days=1)
    return out


def test_api_requires_login(client: TestClient) -> None:
    res = client.get("/api/backtest/ema-crossover", params={"symbol": "RELIANCE"})
    assert res.status_code == 401


def test_api_not_enough_data(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.get("/api/backtest/ema-crossover", params={"symbol": "RELIANCE"})
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "not_enough_data"


def test_api_bad_periods(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.get(
        "/api/backtest/ema-crossover", params={"symbol": "RELIANCE", "fast": 50, "slow": 20}
    )
    assert res.status_code == 422


def test_api_end_to_end(client: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.candles = _trading_rows(300)
    client.post("/api/auth/login", json=OWNER)
    assert client.get("/api/candles", params={"symbol": "RELIANCE"}).status_code == 200
    res = client.get("/api/backtest/ema-crossover", params={"symbol": "RELIANCE"})
    assert res.status_code == 200
    body = res.json()
    assert body["fast"] == 20 and body["slow"] == 50
    assert body["capital"] == "100000"
    assert body["closed_trades"] >= 1
    assert len(body["fast_line"]) == len(body["slow_line"]) + 30
    for t in body["trades"]:
        assert t["entry_day"] <= t["exit_day"]
        assert (
            Decimal(t["pnl"]) == (Decimal(t["exit_price"]) - Decimal(t["entry_price"])) * t["qty"]
        )
