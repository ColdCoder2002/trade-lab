from decimal import Decimal

from backend.analytics.backtest.charges import Charges
from backend.analytics.patterns.money import Money, Priced, price, qty_for, totals
from backend.analytics.patterns.stats import Hit, Trade
from backend.reference.brokers import DEFAULT_PROFILE, PROFILES

DAY = 86400
TS = [1_700_000_000 + k * DAY for k in range(10)]
PROFILE = PROFILES[DEFAULT_PROFILE]


def t(side: str, entry: float, exit_: float, stop: float | None, ei: int = 1, xi: int = 3) -> Trade:
    return Trade(Hit("hammer", 0, 0, side), ei, entry, xi, exit_, 0.0, 0.0, 0.0, "time", stop)


def test_quantity_risks_the_percent_at_the_stop_capped_by_capital() -> None:
    m = Money(capital=Decimal(100_000), risk_pct=Decimal(1))
    assert qty_for(m, Decimal(100), Decimal(90)) == 100  # Rs 1,000 risk / Rs 10 a share
    assert qty_for(m, Decimal(100), Decimal("99.5")) == 1000  # 2,000 by risk, capital caps it
    assert qty_for(m, Decimal(100), None) == 1000


def test_long_and_short_pnl_net_of_charges() -> None:
    m = Money()
    long = price(t("bull", 100, 107, 90), TS, m, PROFILE)
    assert long.qty == 100 and long.gross == Decimal(700)
    assert long.charges.total > 0 and long.net == long.gross - long.charges.total
    assert (long.entry_ts, long.exit_ts) == (TS[1], TS[3])
    short = price(t("bear", 100, 91, 105), TS, m, PROFILE)
    assert short.qty == 200 and short.gross == Decimal(1800)


def _p(net: int, day: int) -> Priced:
    tr = t("bull", 100, 100, None, day, day + 1)
    return Priced(
        tr,
        TS[day],
        TS[day + 1],
        Decimal(100),
        Decimal(100),
        1,
        Decimal(net),
        Charges(),
        Decimal(net),
    )


def test_totals_drawdown_streak_and_profit_factor() -> None:
    x = totals([_p(100, 0), _p(-50, 1), _p(-70, 2), _p(30, 3)])
    assert (x.trades, x.wins, x.losses, x.win_rate) == (4, 2, 2, Decimal("50.0"))
    assert x.gross_profit == 130 and x.gross_loss == -120 and x.net == 10
    assert x.max_drawdown == 120 and x.longest_losing_streak == 2  # 100 -> -20
    assert x.profit_factor == Decimal("1.08") and x.expectancy == Decimal("2.50")
    assert x.avg_bars == Decimal("2.0") and x.avg_days == Decimal("1.0")
    empty = totals([])
    assert empty.trades == 0 and empty.win_rate is None and empty.profit_factor is None
