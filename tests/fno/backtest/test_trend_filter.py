"""Counter-trend rule and the early trend sign a breakout can use before the day type turns."""

from decimal import Decimal

from backend.fno.backtest.strategy import Context, Signal, counter_trend, trend_sign
from backend.fno.strategies import ALL, BREAKOUT_KEYS
from tests.fno.paper.helpers import DAY, at

D = Decimal
UP, DOWN = Signal("CE", D(100), D(140)), Signal("PE", D(140), D(100))


def ctx(**lv: str) -> Context:
    levels = {k: (D(v),) for k, v in lv.items()}
    return Context(day=DAY, now=at(10, 0), today=(), history=(), levels=levels)


def test_counter_trend() -> None:
    assert counter_trend(DOWN, "TREND_UP") and counter_trend(UP, "TREND_DOWN")
    assert not counter_trend(UP, "TREND_UP") and not counter_trend(DOWN, "TREND_DOWN")
    assert not counter_trend(UP, "RANGE") and not counter_trend(DOWN, "Forming")


def test_trend_sign_narrow_opening_range_or_cpr() -> None:
    assert trend_sign(ctx(ORH="26010", ORL="25990", PDH="26100", PDL="25900"))
    assert not trend_sign(ctx(ORH="26090", ORL="25910", PDH="26100", PDL="25900"))
    assert trend_sign(ctx(TC="26010", BC="26000", P="26005"))  # 0.04% wide
    assert not trend_sign(ctx(TC="26100", BC="25900", P="26000"))
    assert not trend_sign(ctx())


def test_breakouts_are_marked() -> None:
    marked = {s.key for s in ALL if s.kind == "breakout"}
    assert marked == BREAKOUT_KEYS and {"orb", "expiry_orb", "gap_go"} <= marked
