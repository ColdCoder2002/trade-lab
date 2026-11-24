"""Phase 2 validation: whole runs checked against numbers worked out by hand.

Angel One delivery (CNC) on trade dates in 2026: brokerage 0.1% (min Rs 2, max Rs 20), STT 0.1%
both sides (to the rupee), stamp 0.015% on buys (to the rupee), NSE 0.00297%, SEBI 0.0001%,
GST 18% on brokerage + exchange + SEBI (+ DP), DP Rs 20 per sell day.
"""

from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from backend.analytics.backtest import metrics
from backend.analytics.backtest import run as engine
from backend.analytics.backtest.charges import order_charges
from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.backtest.types import Candle
from backend.analytics.strategy.risk import Stop
from backend.analytics.tax import compute as tax
from backend.analytics.tax.trades import taxable
from backend.reference.brokers import PROFILES

IST = ZoneInfo("Asia/Kolkata")
D = Decimal
ANGEL = PROFILES["angel_one"]
DAYS = [date(2026, 3, d) for d in (2, 3, 4, 5, 6, 9, 10, 11, 12, 13)]


def candle(i: int, o: float, h: float, low: float, c: float) -> Candle:
    d = DAYS[i]
    ts = int(datetime(d.year, d.month, d.day, 9, 15, tzinfo=IST).timestamp())
    return Candle(ts, D(str(o)), D(str(h)), D(str(low)), D(str(c)), 1000)


def flags(n: int, *on: int) -> list[bool]:
    return [i in on for i in range(n)]


def settings(**kw: object) -> Settings:
    base: dict[str, object] = {
        "capital": D(100000),
        "sizing": Sizing(mode="fixed_qty", value=D(100)),
        "slippage_pct": D(0),
    }
    return Settings(**(base | kw))  # type: ignore[arg-type]


def test_charges_on_one_buy_and_one_sell() -> None:
    buy = order_charges(ANGEL, "CNC", "buy", 100, D(100), DAYS[1])
    # turnover 10,000: brokerage 10.00, STT 10, stamp 1.5 -> 2, NSE 0.297 -> 0.30, SEBI 0.01,
    # GST 18% x (10 + 0.30 + 0.01) = 1.8558 -> 1.86; total 24.17
    assert (buy.brokerage, buy.stt, buy.stamp, buy.exchange, buy.sebi, buy.gst, buy.dp) == (
        D("10.00"),
        D(10),
        D(2),
        D("0.30"),
        D("0.01"),
        D("1.86"),
        D(0),
    )
    assert buy.total == D("24.17")
    sell = order_charges(ANGEL, "CNC", "sell", 100, D(110), DAYS[4])
    # turnover 11,000: brokerage 11.00, STT 11, NSE 0.3267 -> 0.33, SEBI 0.011 -> 0.01, DP 20,
    # GST 18% x (11 + 0.33 + 0.01 + 20) = 5.6412 -> 5.64; total 47.98
    assert (sell.brokerage, sell.stt, sell.stamp, sell.exchange, sell.sebi, sell.gst, sell.dp) == (
        D("11.00"),
        D(11),
        D(0),
        D("0.33"),
        D("0.01"),
        D("5.64"),
        D(20),
    )
    assert sell.total == D("47.98")
    big = order_charges(ANGEL, "CNC", "buy", 1000, D(100), DAYS[1])
    assert big.brokerage == D(20)  # 0.1% of 1,00,000 = 100, capped at Rs 20


def test_signal_trade_end_to_end() -> None:
    # signal at the close of candle 0 -> buy at candle 1's open (100);
    # exit signal at the close of candle 3 -> sell at candle 4's open (110)
    cs = [
        candle(0, 98, 99, 97, 98),
        candle(1, 100, 102, 99, 101),
        candle(2, 101, 104, 100, 103),
        candle(3, 103, 108, 102, 107),
        candle(4, 110, 111, 108, 109),
        candle(5, 109, 110, 108, 109),
    ]
    res = engine.run(cs, flags(6, 0), flags(6, 3), settings())
    (t,) = res.trades
    assert (t.entry_price, t.exit_price, t.qty, t.exit_reason, t.bars_held) == (
        D(100),
        D(110),
        100,
        "SIGNAL",
        3,
    )
    assert t.gross_pnl == D(1000) and t.charges.total == D("72.15")  # 24.17 + 47.98
    assert t.net_pnl == D("927.85")
    s = metrics.summarize(res)
    assert s.final_equity == D("100927.85") and s.return_pct == D("0.93")
    # tax: gain for tax = 1,000 - charges other than STT (14.17 + 36.98) = 948.85;
    # STCG 20% = 189.77; cess 4% = 7.5908 -> 7.59; total 197.36
    report = tax.compute(taxable(res.trades, "CNC"))
    (fy,) = report.years
    assert (
        fy.stcg == D("948.85")
        and fy.tax_stcg == D("189.77")
        and fy.cess == D("7.59")
        and report.total == D("197.36")
    )


def test_stop_target_and_gap_fills() -> None:
    entry = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 99, 100)]
    pct = Stop(kind="pct", value=5)
    # stop 5% under 100 = 95; a candle that trades down to 94 sells at 95
    stopped = engine.run(
        [*entry, candle(2, 99, 99, 94, 96)], flags(3, 0), flags(3), settings(stop_loss=pct)
    )
    assert stopped.trades[0].exit_reason == "SL" and stopped.trades[0].exit_price == D(95)
    # the next candle opens at 90, under the stop: the sale is at the open (worse than 95)
    gapped = engine.run(
        [*entry, candle(2, 90, 92, 88, 91)], flags(3, 0), flags(3), settings(stop_loss=pct)
    )
    assert gapped.trades[0].exit_price == D(90)
    # target 10% = 110: a candle with a high of 111 sells at 110
    target = engine.run(
        [*entry, candle(2, 101, 111, 100, 109)],
        flags(3, 0),
        flags(3),
        settings(target=Stop(kind="pct", value=10)),
    )
    assert target.trades[0].exit_reason == "TARGET" and target.trades[0].exit_price == D(110)


def test_buy_and_hold_and_drawdown() -> None:
    cs = [candle(0, 100, 101, 99, 100), candle(9, 118, 121, 117, 120)]
    # 1,000 shares need 1,00,000 + charges, too much; 999 costs 99,900 + 142.22; 998 costs
    # 99,800 + (20 + 100 + 15 + 2.96 + 0.10 + 4.15) = 99,942.21 -> 998 shares, 57.79 left;
    # value at the end 57.79 + 998 x 120 = 1,19,817.79 -> +19.82%
    bh = metrics.buy_and_hold(cs, D(100000), ANGEL)
    assert bh is not None and bh.final_equity == D("119817.79") and bh.return_pct == D("19.82")
    # peak 120 falls to 90 (25%), later 130 to 117 (10%): the worst is 25%
    assert metrics.max_drawdown([D(100), D(120), D(90), D(130), D(117)]) == (D(30), D("25.00"))
