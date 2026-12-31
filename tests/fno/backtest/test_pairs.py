"""Straddle / strangle: the trailing exit and the expiry-day backtest."""

from datetime import date
from decimal import Decimal

import pytest

from backend.fno.backtest.engine import run_day
from backend.fno.backtest.strategy import PairRule
from backend.fno.sim.day import SimDay
from backend.fno.strategies import ALL, BY_KEY, GROUP
from tests.fno.backtest.helpers import DAY, LOT, SQUARE_OFF, hm, idx, make, path

D = Decimal
STRADDLE, STRANGLE = BY_KEY["expiry_straddle"], BY_KEY["expiry_strangle"]


def expiry(points: dict[int, float], source: str = "recorded", on: date = DAY) -> SimDay:
    p = make(path(points)).payload
    return SimDay({**p, "expiry": on.isoformat(), "source": source})


@pytest.mark.parametrize(
    ("peak", "floor"),
    [(100, 70), (149, 70), (150, 135), (200, 170), (300, 240)],
)
def test_the_floor_trails_only_after_half_is_made(peak: int, floor: int) -> None:
    assert PairRule(width=0).floor(D(100), D(peak)) == D(floor)


def test_two_pairs_of_their_own_type() -> None:
    assert [s.key for s in ALL if s.pair] == ["expiry_straddle", "expiry_strangle"]
    assert GROUP["expiry_straddle"] == GROUP["expiry_strangle"] == "Straddle"


def test_only_the_expiry_day_with_recorded_prices() -> None:
    assert run_day(make(path({})), STRADDLE).trades == []  # the day before the expiry
    assert run_day(expiry({}, source="model"), STRADDLE).trades == []


def test_a_quiet_day_is_sold_at_the_stop() -> None:
    (t,) = run_day(expiry({}), STRADDLE).trades
    assert (t.strike, t.strike2, t.entry_ts) == (26000, 26000, hm(9, 20))
    assert t.exit_kind == "STOP" and t.exit <= t.stop and t.exit_ts < SQUARE_OFF
    assert t.lots == 2 and t.qty == 2 * LOT and t.expiry_day and t.source == "recorded"
    assert t.pnl == ((t.exit - t.entry) * t.qty - t.charges).quantize(D("0.01")) < 0


def test_a_big_move_is_sold_when_part_of_the_best_profit_is_gone() -> None:
    sd = expiry({idx(9, 40): 26300, idx(10, 0): 26150})
    (t,) = run_day(sd, STRADDLE).trades
    assert t.exit_kind == "TARGET" and t.exit > t.entry and t.pnl > 0
    assert hm(10, 0) <= t.exit_ts <= hm(10, 1)
    assert t.stop > t.entry  # the trailed floor


def test_a_move_that_holds_is_closed_at_the_end() -> None:
    (t,) = run_day(expiry({idx(9, 40): 26400}), STRADDLE).trades
    assert t.exit_kind == "CLOSE" and t.exit_ts == SQUARE_OFF and t.pnl > 0


def test_the_strangle_buys_each_side_away_from_the_price() -> None:
    (t,) = run_day(expiry({}), STRANGLE).trades
    assert (t.strike, t.strike2) == (26100, 25900)
    (s,) = run_day(expiry({}), STRADDLE).trades
    assert t.entry < s.entry
