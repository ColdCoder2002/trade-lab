from datetime import date, datetime
from decimal import Decimal

import pytest

from backend.fno.pricing import bs
from backend.fno.pricing.payoff import (
    Leg,
    breakevens,
    extremes,
    net_greeks,
    pnl_at_expiry,
    pnl_today,
)

D = Decimal
EXP = date(2026, 1, 13)
NOW = datetime(2026, 1, 6, 10, 0, tzinfo=bs.IST)
LOT = 65


def ce(side: int, strike: int, prem: str, iv: float | None = 0.13) -> Leg:
    return Leg("CE", side, LOT, D(prem), D(strike), EXP, iv)


def pe(side: int, strike: int, prem: str, iv: float | None = 0.13) -> Leg:
    return Leg("PE", side, LOT, D(prem), D(strike), EXP, iv)


def test_long_call() -> None:
    legs = [ce(1, 26000, "100")]
    assert pnl_at_expiry(legs, D(25900)) == D(-6500)
    assert pnl_at_expiry(legs, D(26250)) == D(9750)
    assert breakevens(legs) == [D(26100)]
    assert extremes(legs) == (None, D(-6500))


def test_short_put_loss_capped_only_at_zero() -> None:
    legs = [pe(-1, 26000, "80")]
    assert extremes(legs) == (D(5200), D("-1684800"))  # loss capped only by Nifty at 0
    assert breakevens(legs) == [D(25920)]


def test_bull_call_spread() -> None:
    legs = [ce(1, 26000, "120"), ce(-1, 26200, "40")]
    assert extremes(legs) == (D(7800), D(-5200))  # (200 - 80) x 65, -80 x 65
    assert breakevens(legs) == [D(26080)]


def test_short_straddle_two_breakevens_unlimited_loss() -> None:
    legs = [ce(-1, 26000, "150"), pe(-1, 26000, "140")]
    assert breakevens(legs) == [D(25710), D(26290)]
    best, worst = extremes(legs)
    assert best == D(290 * LOT) and worst is None


def test_iron_condor() -> None:
    legs = [pe(1, 25700, "20"), pe(-1, 25800, "45"), ce(-1, 26200, "50"), ce(1, 26300, "22")]
    credit = 45 - 20 + 50 - 22  # 53
    assert extremes(legs) == (D(credit * LOT), D((credit - 100) * LOT))
    assert breakevens(legs) == [D(25747), D(26253)]


def test_future_and_empty() -> None:
    fut = [Leg("FUT", -1, LOT, D("26050"))]
    assert pnl_at_expiry(fut, D(26000)) == D(3250)
    assert extremes(fut) == (D(26050 * LOT), None)
    assert breakevens(fut) == [D(26050)]
    assert breakevens([]) == [] and extremes([]) == (D(0), D(0))


def test_today_value_is_between_expiry_and_cost() -> None:
    legs = [ce(1, 26000, "100")]
    today = pnl_today(legs, 26000.0, NOW, 0.065)
    # an ATM call a week out still holds time value: better than the expiry P&L at 26000
    assert today > pnl_at_expiry(legs, D(26000))
    expected = (bs.price(26000, 26000, bs.years_to(EXP, NOW), 0.13, 0.065, True) - 100) * LOT
    assert float(today) == pytest.approx(expected, abs=0.01)


def test_today_without_iv_uses_intrinsic() -> None:
    legs = [ce(1, 26000, "100", iv=None)]
    assert pnl_today(legs, 26200.0, NOW, 0.065) == D(6500)


def test_net_greeks() -> None:
    straddle = [ce(1, 26000, "150"), pe(1, 26000, "140")]
    g = net_greeks(straddle, 26000.0, NOW, 0.065)
    assert abs(g.delta) < 0.1 * LOT  # near delta-neutral
    assert g.gamma > 0 and g.theta < 0 and g.vega > 0
    hedged = [*straddle, Leg("FUT", -1, LOT, D("26000"))]
    assert net_greeks(hedged, 26000.0, NOW, 0.065).delta == pytest.approx(g.delta - LOT)
    expired = net_greeks([ce(1, 26000, "1")], 26100.0, datetime(2026, 1, 14, tzinfo=bs.IST), 0.065)
    assert expired.delta == LOT and expired.theta == 0
