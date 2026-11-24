"""Trailing stops by hand: long entry 100 with a 96 stop unless noted."""

from decimal import Decimal

from backend.analytics.backtest.trailing import (
    TrailState,
    breakeven_stop,
    candidate,
    tighter,
)
from backend.analytics.backtest.types import Candle
from backend.analytics.strategy.risk import (
    AtrTrail,
    Breakeven,
    IndicatorExitTrail,
    IndicatorLevelTrail,
    PctTrail,
    PointsTrail,
    StepTrail,
)

D = Decimal


def st(
    peak: int | float, side: str = "long", entry: int = 100, stop: int | None = 96
) -> TrailState:
    return TrailState(side, D(entry), None if stop is None else D(stop), D(str(peak)))  # type: ignore[arg-type]


def cand(
    rule: object,
    s: TrailState,
    atr: float | None = None,
    level: float | None = None,
    close: int = 106,
) -> Decimal | None:
    return candidate(rule, s, atr=atr, level=level, close=D(close))  # type: ignore[arg-type]


def test_pct_points_atr() -> None:
    assert cand(PctTrail(value=5), st(120)) == D("114.00")
    assert cand(PointsTrail(value=3), st(110)) == D("107.00")
    assert cand(AtrTrail(value=2), st(110), atr=1.5) == D("107.00")
    assert cand(AtrTrail(value=2), st(110), atr=None) is None


def test_activation() -> None:
    rule = PctTrail(value=5, activation_pct=10)
    assert cand(rule, st(105)) is None
    assert cand(rule, st(111)) == D("105.45")


def test_step() -> None:
    # gain 11% -> 2 steps of 5% -> stop 96 + 2 x 2% of 100 = 100
    assert cand(StepTrail(value=5, lift=2), st(111)) == D("100.00")
    assert cand(StepTrail(value=5, lift=2), st(104)) is None


def test_indicator_level_only_below_price() -> None:
    rule = IndicatorLevelTrail()
    assert cand(rule, st(110), level=104.0, close=106) == D("104.00")
    assert cand(rule, st(110), level=108.0, close=106) is None
    assert cand(IndicatorExitTrail(), st(110)) is None  # handled at the close by the engine


def test_short_mirror() -> None:
    assert cand(PctTrail(value=5), st(80, side="short", stop=104)) == D("84.00")
    assert cand(PointsTrail(value=3), st(90, side="short", stop=104)) == D("93.00")


def test_breakeven() -> None:
    rule = Breakeven(trigger_pct=3)
    assert breakeven_stop(rule, st(102), D(0)) is None
    assert breakeven_stop(rule, st(104), D("0.5")) == D("100.00")
    plus = Breakeven(trigger_pct=3, plus_charges=True)
    assert breakeven_stop(plus, st(104), D("0.5")) == D("100.50")
    assert breakeven_stop(plus, st(96, side="short", stop=104), D("0.5")) == D("99.50")


def test_tighter_never_loosens() -> None:
    assert tighter("long", D(96), D(94)) == D(96)
    assert tighter("long", D(96), D(99)) == D(99)
    assert tighter("short", D(104), D(106)) == D(104)
    assert tighter("long", None, D(90)) == D(90)
    assert tighter("long", D(90), None) == D(90)


def test_peak_basis() -> None:
    s = st(100)
    s.update_peak(Candle(0, D(100), D(110), D(99), D(105)), "close")
    assert s.peak == D(105)
    s.update_peak(Candle(0, D(100), D(110), D(99), D(103)), "high")
    assert s.peak == D(110)
