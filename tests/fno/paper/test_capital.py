"""Capital rules: loss limits, stop-loss streak, risk halving below the peak."""

from datetime import date, timedelta
from decimal import Decimal

from backend.fno.paper import capital
from backend.fno.paper.capital import Close
from tests.fno.paper.helpers import DAY, at

D = Decimal
FIVE_LAKH = D(500000)  # the rules are percentages; the numbers below use Rs 5 lakh


def gate(closes: list[Close], charges: dict[date, Decimal] | None = None) -> capital.Gate:
    return capital.check(closes, charges or {}, DAY, FIVE_LAKH)


def test_fresh_wallet_trades_at_1_percent() -> None:
    g = gate([])
    assert g.blocked is None and g.risk_pct == D(1) and g.equity == FIVE_LAKH
    # the paper wallet: all Rs 10 lakh trades
    ten_lakh = D(1000000)
    assert ten_lakh == capital.CAPITAL
    assert capital.check([], {}, DAY).equity == ten_lakh


def test_daily_loss_limit_2_percent_counts_charges() -> None:
    # Rs 9,900 lost + Rs 100 charges = Rs 10,000 = 2% of Rs 5 lakh
    g = gate([Close(at(10, 0), DAY, D(-9900), False)], {DAY: D(100)})
    assert g.blocked is not None and "Daily loss limit" in g.blocked
    assert gate([Close(at(10, 0), DAY, D(-9800), False)], {DAY: D(100)}).blocked is None


def test_weekly_and_monthly_limits() -> None:
    fri = DAY + timedelta(days=4)  # Friday 9 Jan; Monday-Thursday lost Rs 5,000 a day
    week = [
        Close(at(10, 0, DAY + timedelta(days=d)), DAY + timedelta(days=d), D(-5000), False)
        for d in range(4)
    ]
    g = capital.check(week, {}, fri, FIVE_LAKH)
    assert g.blocked is not None and "Weekly" in g.blocked and g.week_pnl == D(-20000)
    # the month: Rs 40,000 lost before this week (other weeks of January)
    old = [
        Close(at(10, 0, DAY - timedelta(days=d)), DAY - timedelta(days=d), D(-10000), False)
        for d in (3, 4)
    ]
    jan = date(2026, 1, 30)  # Friday; old losses: Fri 2 + Thu 1 Jan, plus this list
    more = [
        Close(at(10, 0, date(2026, 1, d)), date(2026, 1, d), D(-6000), False) for d in (12, 19, 26)
    ]
    m = capital.check(old + more + week, {}, jan, FIVE_LAKH)
    assert m.blocked is not None and "Monthly" in m.blocked


def test_three_stops_in_a_row_today() -> None:
    stops = [Close(at(10, m), DAY, D(-100), True) for m in (0, 20, 40)]
    g = gate(stops)
    assert g.blocked is not None and "3 stop-losses" in g.blocked
    # a winner in between breaks the streak
    mixed = [*stops[:2], Close(at(10, 30), DAY, D(500), False), stops[2]]
    assert gate(mixed).blocked is None


def test_the_user_may_keep_trading_after_three_stops_but_not_past_a_loss_limit() -> None:
    stops = [Close(at(10, m), DAY, D(-100), True) for m in (0, 20, 40)]
    assert gate(stops).stops_block
    g = capital.check(stops, {}, DAY, FIVE_LAKH, keep_trading=True)
    assert g.blocked is None and not g.stops_block and g.stops_in_a_row == 3
    big = [Close(at(10, m), DAY, D(-4000), True) for m in (0, 20, 40)]
    for on in (False, True):
        g = capital.check(big, {}, DAY, FIVE_LAKH, keep_trading=on)
        assert g.blocked is not None and "Daily loss limit" in g.blocked and not g.stops_block


def test_no_wait_after_one_or_two_stops() -> None:
    stops = [Close(at(10, m), DAY, D(-100), True) for m in (0, 5)]
    assert gate(stops[:1]).blocked is None and gate(stops).blocked is None


def test_risk_halves_5_percent_below_the_peak() -> None:
    old = DAY - timedelta(days=10)
    win = Close(at(10, 0, old), old, D(50000), False)  # peak 5.5 lakh
    loss = Close(at(10, 0, old + timedelta(days=1)), old + timedelta(days=1), D(-28000), False)
    g = gate([win, loss])
    assert g.peak == D(550000) and g.equity == D(522000) and g.risk_pct == D("0.5")
