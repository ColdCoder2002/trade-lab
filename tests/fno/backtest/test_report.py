"""Report card: train / test split, numbers, and the pass rule that gates live calls."""

from datetime import date
from decimal import Decimal

from backend.fno.backtest.engine import Trade
from backend.fno.backtest.report import card, summarize

D = Decimal


def trade(day: date, r: str, i: int = 0) -> Trade:
    pnl = D(r) * 5000
    return Trade(
        day=day,
        side="CE",
        strike=26000,
        reason="",
        stop=D(25950),
        target=D(26100),
        entry_ts=day.toordinal() * 86400 + i,
        entry=D(100),
        exit_ts=0,
        exit=D(100),
        exit_kind="TARGET",
        lots=1,
        qty=65,
        risk=D(5000),
        charges=D(50),
        pnl=pnl,
        r=D(r),
        expiry_day=False,
        source="model",
    )


def test_summary_numbers() -> None:
    d = date(2025, 3, 3)
    s = summarize([trade(d, "2", 0), trade(d, "-1", 1), trade(d, "-1", 2), trade(d, "1.5", 3)])
    assert (s.trades, s.wins, s.win_rate) == (4, 2, D("50.00"))
    assert s.avg_r == D("0.38")
    assert s.profit_factor == D("1.75")
    assert s.pnl == D("7500.00") and s.charges == D("200.00")
    assert s.max_dd_r == D("2.00")
    empty = summarize([])
    assert (empty.trades, empty.avg_r, empty.profit_factor) == (0, D(0), None)


def test_pass_needs_both_periods_and_test_quality() -> None:
    train = [trade(date(2023, 1, 2), r, i) for i, r in enumerate(["1", "-1", "1"])]
    test = [trade(date(2025, 6, 2), r, i) for i, r in enumerate(["1", "-1", "0.5"] * 15)]
    c = card(train + test)
    assert c.train.trades == 3 and c.test.trades == 45
    assert c.passed and c.reasons == ()

    few = card(train + test[:30])
    assert not few.passed and few.reasons == ("Only 30 test trades (need 40)",)

    losing_train = [trade(date(2023, 1, 2), "-1")]
    c = card(losing_train + test)
    assert not c.passed and c.reasons == ("Lost money in the train years",)


def test_weak_test_years_fail() -> None:
    train = [trade(date(2022, 1, 3), "1")]
    test = [trade(date(2025, 6, 2), r, i) for i, r in enumerate(["1", "-1", "0.1"] * 15)]
    c = card(train + test)
    assert not c.passed
    assert "Test average 0.03R (need 0.15R)" in c.reasons
    assert "Test profit factor 1.10 (need 1.2)" in c.reasons
    deep = [trade(date(2025, 6, 2), "-1", i) for i in range(13)]
    deep += [trade(date(2025, 7, 1), "3", 100 + i) for i in range(40)]
    assert "Test drawdown 13.00R (max 12R)" in card(train + deep).reasons
