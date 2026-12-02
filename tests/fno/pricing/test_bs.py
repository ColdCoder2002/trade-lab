import math
from datetime import date, datetime

import pytest

from backend.fno.pricing import bs


def test_textbook_prices() -> None:
    # Hull: S=100, K=100, T=1, r=5%, vol=20% -> call 10.45, put 5.57
    assert bs.price(100, 100, 1, 0.2, 0.05, True) == pytest.approx(10.4506, abs=1e-4)
    assert bs.price(100, 100, 1, 0.2, 0.05, False) == pytest.approx(5.5735, abs=1e-4)


@pytest.mark.parametrize("strike", [24000, 25900, 27500])
def test_put_call_parity(strike: float) -> None:
    s, t, r, v = 25900.0, 6 / 365, 0.065, 0.12
    c, p = bs.price(s, strike, t, v, r, True), bs.price(s, strike, t, v, r, False)
    assert c - p == pytest.approx(s - strike * math.exp(-r * t), abs=1e-6)


@pytest.mark.parametrize(("strike", "call"), [(25500, True), (25900, False), (26400, True)])
def test_implied_vol_round_trip(strike: float, call: bool) -> None:
    s, t, r = 25893.25, 5.5 / 365, 0.065
    prem = bs.price(s, strike, t, 0.137, r, call)
    iv = bs.implied_vol(prem, s, strike, t, r, call)
    assert iv == pytest.approx(0.137, abs=1e-5)


def test_implied_vol_none_below_intrinsic() -> None:
    # a 25000 call with Nifty at 25900 cannot trade at 500
    assert bs.implied_vol(500, 25900, 25000, 5 / 365, 0.065, True) is None
    assert bs.implied_vol(0, 25900, 26000, 5 / 365, 0.065, True) is None


def test_greeks_signs_and_ranges() -> None:
    s, t, r, v = 25900.0, 6 / 365, 0.065, 0.12
    c = bs.greeks(s, 25900, t, v, r, True)
    p = bs.greeks(s, 25900, t, v, r, False)
    assert 0.5 < c.delta < 0.6 and -0.5 < p.delta < -0.4
    assert c.delta - p.delta == pytest.approx(1)
    assert c.gamma == pytest.approx(p.gamma) and c.gamma > 0
    assert c.theta < 0 and p.theta < 0  # options lose value every day
    assert c.vega == pytest.approx(p.vega) and c.vega > 0
    # theta is per day: about the price drop over one day with nothing else moving
    drop = bs.price(s, 25900, t, v, r, True) - bs.price(s, 25900, t - 1 / 365, v, r, True)
    assert -c.theta == pytest.approx(drop, rel=0.1)


def test_years_to_expiry() -> None:
    now = datetime(2026, 12, 2, 13, 20, tzinfo=bs.IST)
    assert bs.years_to(date(2026, 12, 8), now) == pytest.approx((6 * 24 + 2 + 1 / 6) / 24 / 365)
    after = datetime(2026, 12, 8, 15, 45, tzinfo=bs.IST)
    assert bs.years_to(date(2026, 12, 8), after) == bs.MIN_YEARS
