"""Golden values: lib/fno/sim.test.ts checks the browser gives the same numbers."""

from datetime import date
from decimal import Decimal

from backend.fno.sim.pricing import Minute, option_minute, premium, spot_at, tick_round

M = Minute(1767584700, 26000.0, 26012.5, 25990.25, 25995.0)  # 5 Jan 2026 09:15, falling
E = date(2026, 1, 6)


def test_spot_path_falling_minute_goes_high_then_low() -> None:
    got = [round(spot_at(M, s), 4) for s in (0, 10, 20, 30, 40, 50, 60)]
    assert got == [26000.0, 26006.25, 26012.5, 26001.375, 25990.25, 25992.625, 25995.0]


def test_spot_path_rising_minute_goes_low_then_high() -> None:
    up = Minute(0, 100.0, 110.0, 95.0, 105.0)
    assert [spot_at(up, s) for s in (0, 20, 40, 60, 99)] == [100.0, 95.0, 110.0, 105.0, 105.0]


def test_premium_golden() -> None:
    assert premium(26000.0, 26000, E, M.ts, 0.12, 0.065, True) == Decimal("76.10")
    assert premium(26000.0, 26000, E, M.ts, 0.12, 0.065, False) == Decimal("70.25")
    assert premium(26010.0, 26300, E, 1767598200, 0.15, 0.065, True) == Decimal("9.40")
    assert premium(25800.0, 26300, E, 1767598200, 0.15, 0.065, True) == Decimal("0.80")


def test_tick_round_and_floor() -> None:
    assert [tick_round(x) for x in (0.01, 12.024, 12.025, 12.076)] == [
        Decimal("0.05"),
        Decimal("12.00"),
        Decimal("12.05"),
        Decimal("12.10"),
    ]


def test_put_minute_high_comes_from_index_low() -> None:
    px = option_minute(M, 26000, E, 0.12, 0.065, call=False)
    assert (px.open, px.high, px.low, px.close) == (
        Decimal("70.25"),
        Decimal("75.10"),
        Decimal("64.35"),
        Decimal("72.70"),
    )
    assert px.end - px.ts == 60
