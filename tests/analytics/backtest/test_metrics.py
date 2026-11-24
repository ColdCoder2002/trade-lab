from datetime import date
from decimal import Decimal

from backend.analytics.backtest.charges import Charges, order_charges
from backend.analytics.backtest.metrics import (
    buy_and_hold,
    cagr,
    drawdown_series,
    max_drawdown,
    sharpe_sortino,
    summarize,
    trade_stats,
)
from backend.analytics.backtest.types import Candle, EquityPoint, RunResult, Trade
from backend.reference.brokers import PROFILES

D = Decimal


def trade(pnl: int, bars: int = 2, is_open: bool = False, alt: int | None = None) -> Trade:
    return Trade(
        "long",
        0,
        D(100),
        1,
        D(100),
        1,
        "SIGNAL",
        D(pnl),
        Charges(),
        bars,
        is_open,
        alt is not None,
        None if alt is None else D(alt),
    )


def test_drawdown() -> None:
    eq = [D(v) for v in (100, 120, 90, 130, 117)]
    assert max_drawdown(eq) == (D(30), D("25.00"))
    assert drawdown_series(eq) == [D(0), D(0), D("-25.00"), D(0), D("-10.00")]


def test_cagr() -> None:
    # 1.21x over 731 days (2.0014 years) -> 9.99%
    assert cagr(D(100), D(121), date(2020, 1, 1), date(2022, 1, 1)) == D("9.99")
    assert cagr(D(100), D(0), date(2020, 1, 1), date(2022, 1, 1)) == 0


def test_trade_stats_by_hand() -> None:
    s = trade_stats([trade(p) for p in (100, -50, 200, -25, -25)] + [trade(999, is_open=True)])
    assert (s.trades, s.wins, s.losses, s.win_rate_pct) == (5, 2, 3, D("40.00"))
    assert s.profit_factor == D("3.00")  # 300 / 100
    assert (s.avg_win, s.avg_loss, s.expectancy) == (D("150.00"), D("-33.33"), D("40.00"))
    assert (s.best, s.worst, s.longest_losing_streak) == (D(200), D(-50), 2)
    assert trade_stats([trade(10)]).profit_factor is None


def test_sharpe_flat_and_rising() -> None:
    assert sharpe_sortino([D(100)] * 5) == (0.0, 0.0)
    sh, so = sharpe_sortino([D(v) for v in (100, 101, 100.5, 102, 103)])
    assert sh > 0 and so > sh


def test_summary_and_ambiguous_range() -> None:
    day = 86400
    res = RunResult(
        capital=D(1000),
        trades=[trade(50, alt=-30), trade(-20)],
        equity=[
            EquityPoint(i * day, D(v), i in (1, 2)) for i, v in enumerate((1000, 1040, 1010, 1030))
        ],
        ambiguous=1,
    )
    s = summarize(res)
    assert (s.final_equity, s.net_pnl, s.return_pct) == (D(1030), D(30), D("3.00"))
    assert s.exposure_pct == D("50.00")
    assert s.max_drawdown_pct == D("2.88")  # 1040 -> 1010
    assert (s.ambiguous_best, s.ambiguous_worst) == (D(30), D(-50))  # 50 could have been -30


def test_buy_and_hold_pays_charges() -> None:
    c = [
        Candle(1767584700, D(100), D(101), D(99), D(100)),
        Candle(1767671100, D(120), D(121), D(119), D(120)),
    ]
    bh = buy_and_hold(c, D(10000), PROFILES["angel_one"])
    assert bh is not None
    # 99 shares (100 + charges would exceed Rs 10,000)
    ch = order_charges(PROFILES["angel_one"], "CNC", "buy", 99, D(100), date(2026, 1, 5)).total
    assert bh.final_equity == D(10000) - 9900 - ch + 99 * 120
