# ruff: noqa: E501  (the pattern table keeps one pattern per line)
"""Candlestick patterns: 1 to 5 candles, each with its rule, meaning and a textbook shape.

A rule looks at the pattern's last candle `i` (the candle that completes it). Reversal patterns
need the trend they reverse (a bullish reversal after a fall). Shapes are example candles
(open, high, low, close) on a 0-100 scale for the diagram in the app.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from backend.analytics.patterns.shapes import Bars

Side = Literal["bull", "bear", "neutral"]
Kind = Literal["reversal", "continuation", "indecision"]
Shape = tuple[tuple[float, float, float, float], ...]
Rule = Callable[[Bars, int], bool]


@dataclass(frozen=True)
class Pattern:
    id: str
    name: str
    side: Side
    bars: int
    kind: Kind
    about: str
    shape: Shape
    rule: Rule

    def detect(self, b: Bars, i: int) -> bool:
        if i < self.bars - 1 or i >= len(b):
            return False
        try:
            return bool(self.rule(b, i))
        except ZeroDivisionError:
            return False


def _down(b: Bars, i: int, n: int) -> bool:
    return b.trend(i - n + 1) == "down"


def _up(b: Bars, i: int, n: int) -> bool:
    return b.trend(i - n + 1) == "up"


# ---------- one candle ----------


def _hammer_shape(b: Bars, k: int) -> bool:
    body = b.body(k)
    r = b.rng(k)
    return r > 0 and body > 0 and b.lower(k) >= 2 * body and b.upper(k) <= r * 0.12


def _inverted_shape(b: Bars, k: int) -> bool:
    body = b.body(k)
    r = b.rng(k)
    return r > 0 and body > 0 and b.upper(k) >= 2 * body and b.lower(k) <= r * 0.12


def hammer(b: Bars, i: int) -> bool:
    return _down(b, i, 1) and _hammer_shape(b, i)


def hanging_man(b: Bars, i: int) -> bool:
    return _up(b, i, 1) and _hammer_shape(b, i)


def inverted_hammer(b: Bars, i: int) -> bool:
    return _down(b, i, 1) and _inverted_shape(b, i)


def shooting_star(b: Bars, i: int) -> bool:
    return _up(b, i, 1) and _inverted_shape(b, i)


def doji(b: Bars, i: int) -> bool:
    return b.doji(i) and b.rng(i) >= b.avg_range(i) * 0.3


def dragonfly_doji(b: Bars, i: int) -> bool:
    r = b.rng(i)
    return b.doji(i) and b.upper(i) <= r * 0.1 and b.lower(i) >= r * 0.6


def gravestone_doji(b: Bars, i: int) -> bool:
    r = b.rng(i)
    return b.doji(i) and b.lower(i) <= r * 0.1 and b.upper(i) >= r * 0.6


def long_legged_doji(b: Bars, i: int) -> bool:
    r = b.rng(i)
    return (
        b.doji(i) and b.upper(i) >= r * 0.3 and b.lower(i) >= r * 0.3 and r >= b.avg_range(i) * 1.2
    )


def spinning_top(b: Bars, i: int) -> bool:
    r = b.rng(i)
    body = b.body(i)
    return not b.doji(i) and r > 0 and body <= r * 0.3 and b.upper(i) > body and b.lower(i) > body


def high_wave(b: Bars, i: int) -> bool:
    body = b.body(i)
    return (
        not b.doji(i)
        and body > 0
        and b.upper(i) >= 3 * body
        and b.lower(i) >= 3 * body
        and b.rng(i) >= b.avg_range(i) * 1.2
    )


def bullish_marubozu(b: Bars, i: int) -> bool:
    return b.bull(i) and b.long(i) and b.body(i) >= b.rng(i) * 0.95


def bearish_marubozu(b: Bars, i: int) -> bool:
    return b.bear(i) and b.long(i) and b.body(i) >= b.rng(i) * 0.95


def bullish_belt_hold(b: Bars, i: int) -> bool:
    return _down(b, i, 1) and b.bull(i) and b.long(i) and b.lower(i) <= b.rng(i) * 0.03


def bearish_belt_hold(b: Bars, i: int) -> bool:
    return _up(b, i, 1) and b.bear(i) and b.long(i) and b.upper(i) <= b.rng(i) * 0.03


# ---------- two candles ----------


def bullish_engulfing(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.bull(i)
        and b.open[i] <= b.close[p]
        and b.close[i] >= b.open[p]
        and b.body(i) > b.body(p)
    )


def bearish_engulfing(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _up(b, i, 2)
        and b.bull(p)
        and b.bear(i)
        and b.open[i] >= b.close[p]
        and b.close[i] <= b.open[p]
        and b.body(i) > b.body(p)
    )


def piercing_line(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.long(p)
        and b.bull(i)
        and b.open[i] < b.close[p]
        and b.mid(p) < b.close[i] < b.open[p]
    )


def dark_cloud_cover(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _up(b, i, 2)
        and b.bull(p)
        and b.long(p)
        and b.bear(i)
        and b.open[i] > b.close[p]
        and b.open[p] < b.close[i] < b.mid(p)
    )


def _harami(b: Bars, i: int, first_bear: bool, cross: bool) -> bool:
    p = i - 1
    first = b.bear(p) if first_bear else b.bull(p)
    inner = b.doji(i) if cross else (b.bull(i) if first_bear else b.bear(i)) and b.small(i)
    return first and b.long(p) and inner and b.inside_body(i, p) and b.body(i) < b.body(p)


def bullish_harami(b: Bars, i: int) -> bool:
    return _down(b, i, 2) and _harami(b, i, True, False)


def bearish_harami(b: Bars, i: int) -> bool:
    return _up(b, i, 2) and _harami(b, i, False, False)


def bullish_harami_cross(b: Bars, i: int) -> bool:
    return _down(b, i, 2) and _harami(b, i, True, True)


def bearish_harami_cross(b: Bars, i: int) -> bool:
    return _up(b, i, 2) and _harami(b, i, False, True)


def tweezer_bottom(b: Bars, i: int) -> bool:
    p = i - 1
    return _down(b, i, 2) and b.bear(p) and b.bull(i) and b.near(b.low[i], b.low[p], i)


def tweezer_top(b: Bars, i: int) -> bool:
    p = i - 1
    return _up(b, i, 2) and b.bull(p) and b.bear(i) and b.near(b.high[i], b.high[p], i)


def bullish_kicker(b: Bars, i: int) -> bool:
    p = i - 1
    return b.bear(p) and b.long(p) and b.bull(i) and b.long(i) and b.open[i] > b.open[p]


def bearish_kicker(b: Bars, i: int) -> bool:
    p = i - 1
    return b.bull(p) and b.long(p) and b.bear(i) and b.long(i) and b.open[i] < b.open[p]


def on_neck(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.long(p)
        and b.bull(i)
        and b.open[i] < b.low[p]
        and b.near(b.close[i], b.low[p], i)
    )


def in_neck(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.long(p)
        and b.bull(i)
        and b.open[i] < b.low[p]
        and b.close[p] < b.close[i] <= b.close[p] + b.body(p) * 0.1
    )


def thrusting(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.long(p)
        and b.bull(i)
        and b.open[i] < b.low[p]
        and b.close[p] + b.body(p) * 0.1 < b.close[i] < b.mid(p)
    )


def homing_pigeon(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.long(p)
        and b.bear(i)
        and b.inside_body(i, p)
        and b.body(i) < b.body(p)
    )


def descending_hawk(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _up(b, i, 2)
        and b.bull(p)
        and b.long(p)
        and b.bull(i)
        and b.inside_body(i, p)
        and b.body(i) < b.body(p)
    )


def matching_low(b: Bars, i: int) -> bool:
    p = i - 1
    return _down(b, i, 2) and b.bear(p) and b.bear(i) and b.near(b.close[i], b.close[p], i)


def matching_high(b: Bars, i: int) -> bool:
    p = i - 1
    return _up(b, i, 2) and b.bull(p) and b.bull(i) and b.near(b.close[i], b.close[p], i)


def bullish_separating_lines(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _up(b, i, 2) and b.bear(p) and b.bull(i) and b.long(i) and b.near(b.open[i], b.open[p], i)
    )


def bearish_separating_lines(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2) and b.bull(p) and b.bear(i) and b.long(i) and b.near(b.open[i], b.open[p], i)
    )


def bullish_meeting_lines(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _down(b, i, 2)
        and b.bear(p)
        and b.long(p)
        and b.bull(i)
        and b.long(i)
        and b.near(b.close[i], b.close[p], i)
    )


def bearish_meeting_lines(b: Bars, i: int) -> bool:
    p = i - 1
    return (
        _up(b, i, 2)
        and b.bull(p)
        and b.long(p)
        and b.bear(i)
        and b.long(i)
        and b.near(b.close[i], b.close[p], i)
    )


# ---------- three candles ----------


def _star(b: Bars, i: int, bull: bool, doji: bool) -> bool:
    a, m = i - 2, i - 1
    middle = b.doji(m) if doji else b.small(m)
    if bull:
        return (
            _down(b, i, 3)
            and b.bear(a)
            and b.long(a)
            and middle
            and b.top(m) < b.bottom(a)
            and b.bull(i)
            and b.close[i] > b.mid(a)
        )
    return (
        _up(b, i, 3)
        and b.bull(a)
        and b.long(a)
        and middle
        and b.bottom(m) > b.top(a)
        and b.bear(i)
        and b.close[i] < b.mid(a)
    )


def morning_star(b: Bars, i: int) -> bool:
    return _star(b, i, True, False)


def evening_star(b: Bars, i: int) -> bool:
    return _star(b, i, False, False)


def morning_doji_star(b: Bars, i: int) -> bool:
    return _star(b, i, True, True)


def evening_doji_star(b: Bars, i: int) -> bool:
    return _star(b, i, False, True)


def bullish_abandoned_baby(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _down(b, i, 3)
        and b.bear(a)
        and b.doji(m)
        and b.high[m] < b.low[a]
        and b.bull(i)
        and b.low[i] > b.high[m]
    )


def bearish_abandoned_baby(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _up(b, i, 3)
        and b.bull(a)
        and b.doji(m)
        and b.low[m] > b.high[a]
        and b.bear(i)
        and b.high[i] < b.low[m]
    )


def three_white_soldiers(b: Bars, i: int) -> bool:
    ks = (i - 2, i - 1, i)
    return (
        all(b.bull(k) and b.body(k) >= b.avg_body(k) * 0.8 for k in ks)
        and b.close[i - 2] < b.close[i - 1] < b.close[i]
        and all(b.bottom(k - 1) <= b.open[k] <= b.top(k - 1) for k in ks[1:])
        and all(b.upper(k) <= b.body(k) * 0.35 for k in ks)
    )


def three_black_crows(b: Bars, i: int) -> bool:
    ks = (i - 2, i - 1, i)
    return (
        all(b.bear(k) and b.body(k) >= b.avg_body(k) * 0.8 for k in ks)
        and b.close[i - 2] > b.close[i - 1] > b.close[i]
        and all(b.bottom(k - 1) <= b.open[k] <= b.top(k - 1) for k in ks[1:])
        and all(b.lower(k) <= b.body(k) * 0.35 for k in ks)
    )


def identical_three_crows(b: Bars, i: int) -> bool:
    return three_black_crows(b, i) and all(b.near(b.open[k], b.close[k - 1], k) for k in (i - 1, i))


def three_inside_up(b: Bars, i: int) -> bool:
    a = i - 2
    return (
        _down(b, i, 3) and _harami(b, i - 1, True, False) and b.bull(i) and b.close[i] > b.open[a]
    )


def three_inside_down(b: Bars, i: int) -> bool:
    a = i - 2
    return _up(b, i, 3) and _harami(b, i - 1, False, False) and b.bear(i) and b.close[i] < b.open[a]


def three_outside_up(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _down(b, i, 3)
        and b.bear(a)
        and b.bull(m)
        and b.open[m] <= b.close[a]
        and b.close[m] >= b.open[a]
        and b.bull(i)
        and b.close[i] > b.close[m]
    )


def three_outside_down(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _up(b, i, 3)
        and b.bull(a)
        and b.bear(m)
        and b.open[m] >= b.close[a]
        and b.close[m] <= b.open[a]
        and b.bear(i)
        and b.close[i] < b.close[m]
    )


def upside_tasuki_gap(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _up(b, i, 3)
        and b.bull(a)
        and b.bull(m)
        and b.low[m] > b.high[a]
        and b.bear(i)
        and b.bottom(m) < b.open[i] < b.top(m)
        and b.high[a] < b.close[i] < b.low[m]
    )


def downside_tasuki_gap(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _down(b, i, 3)
        and b.bear(a)
        and b.bear(m)
        and b.high[m] < b.low[a]
        and b.bull(i)
        and b.bottom(m) < b.open[i] < b.top(m)
        and b.high[m] < b.close[i] < b.low[a]
    )


def bullish_tri_star(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _down(b, i, 3)
        and b.doji(a)
        and b.doji(m)
        and b.doji(i)
        and b.top(m) < b.bottom(a)
        and b.bottom(i) > b.top(m)
    )


def bearish_tri_star(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _up(b, i, 3)
        and b.doji(a)
        and b.doji(m)
        and b.doji(i)
        and b.bottom(m) > b.top(a)
        and b.top(i) < b.bottom(m)
    )


def two_crows(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _up(b, i, 3)
        and b.bull(a)
        and b.long(a)
        and b.bear(m)
        and b.body_gap_up(m)
        and b.bear(i)
        and b.bottom(m) < b.open[i] < b.top(m)
        and b.open[a] < b.close[i] < b.close[a]
    )


def upside_gap_two_crows(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _up(b, i, 3)
        and b.bull(a)
        and b.long(a)
        and b.bear(m)
        and b.body_gap_up(m)
        and b.bear(i)
        and b.open[i] > b.open[m]
        and b.close[i] < b.close[m]
        and b.close[i] > b.close[a]
    )


def advance_block(b: Bars, i: int) -> bool:
    ks = (i - 2, i - 1, i)
    return (
        _up(b, i, 3)
        and all(b.bull(k) for k in ks)
        and b.close[i - 2] < b.close[i - 1] < b.close[i]
        and b.body(i - 2) > b.body(i - 1) > b.body(i)
        and b.upper(i) > b.upper(i - 2)
        and b.upper(i) >= b.body(i) * 0.5
    )


def deliberation(b: Bars, i: int) -> bool:
    return (
        _up(b, i, 3)
        and b.bull(i - 2)
        and b.long(i - 2)
        and b.bull(i - 1)
        and b.long(i - 1)
        and b.small(i)
        and b.open[i] >= b.close[i - 1] - b.avg_range(i) * 0.05
    )


def stick_sandwich(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _down(b, i, 3)
        and b.bear(a)
        and b.bull(m)
        and b.bear(i)
        and b.close[m] > b.open[a]
        and b.near(b.close[i], b.close[a], i)
    )


def unique_three_river(b: Bars, i: int) -> bool:
    a, m = i - 2, i - 1
    return (
        _down(b, i, 3)
        and b.bear(a)
        and b.long(a)
        and b.bear(m)
        and b.inside_body(m, a)
        and b.low[m] < b.low[a]
        and b.bull(i)
        and b.small(i)
        and b.close[i] < b.close[m]
    )


# ---------- four and five candles ----------


def _three_methods(b: Bars, i: int, bull: bool) -> bool:
    a = i - 4
    inner = (i - 3, i - 2, i - 1)
    if bull:
        return (
            _up(b, i, 5)
            and b.bull(a)
            and b.long(a)
            and all(b.small(k) and b.high[k] <= b.high[a] and b.low[k] >= b.low[a] for k in inner)
            and sum(1 for k in inner if b.bear(k)) >= 2
            and b.bull(i)
            and b.long(i)
            and b.close[i] > b.close[a]
        )
    return (
        _down(b, i, 5)
        and b.bear(a)
        and b.long(a)
        and all(b.small(k) and b.high[k] <= b.high[a] and b.low[k] >= b.low[a] for k in inner)
        and sum(1 for k in inner if b.bull(k)) >= 2
        and b.bear(i)
        and b.long(i)
        and b.close[i] < b.close[a]
    )


def rising_three_methods(b: Bars, i: int) -> bool:
    return _three_methods(b, i, True)


def falling_three_methods(b: Bars, i: int) -> bool:
    return _three_methods(b, i, False)


def mat_hold(b: Bars, i: int) -> bool:
    a = i - 4
    inner = (i - 3, i - 2, i - 1)
    return (
        _up(b, i, 5)
        and b.bull(a)
        and b.long(a)
        and b.body_gap_up(i - 3)
        and all(b.small(k) and b.low[k] > b.bottom(a) for k in inner)
        and b.bull(i)
        and b.close[i] > max(b.high[k] for k in inner)
    )


def bullish_breakaway(b: Bars, i: int) -> bool:
    a = i - 4
    return (
        _down(b, i, 5)
        and b.bear(a)
        and b.long(a)
        and b.bear(i - 3)
        and b.body_gap_down(i - 3)
        and b.close[i - 1] < b.close[i - 3]
        and b.bull(i)
        and b.long(i)
        and b.top(i - 3) < b.close[i] < b.bottom(a)
    )


def bearish_breakaway(b: Bars, i: int) -> bool:
    a = i - 4
    return (
        _up(b, i, 5)
        and b.bull(a)
        and b.long(a)
        and b.bull(i - 3)
        and b.body_gap_up(i - 3)
        and b.close[i - 1] > b.close[i - 3]
        and b.bear(i)
        and b.long(i)
        and b.top(a) < b.close[i] < b.bottom(i - 3)
    )


def ladder_bottom(b: Bars, i: int) -> bool:
    ks = (i - 4, i - 3, i - 2)
    return (
        _down(b, i, 5)
        and all(b.bear(k) for k in ks)
        and b.open[i - 4] > b.open[i - 3] > b.open[i - 2]
        and b.close[i - 4] > b.close[i - 3] > b.close[i - 2]
        and b.bear(i - 1)
        and b.upper(i - 1) >= b.body(i - 1)
        and b.bull(i)
        and b.open[i] > b.top(i - 1)
    )


def three_line_strike_bull(b: Bars, i: int) -> bool:
    return (
        three_white_soldiers(b, i - 1)
        and b.bear(i)
        and b.open[i] >= b.close[i - 1]
        and b.close[i] <= b.open[i - 3]
    )


def three_line_strike_bear(b: Bars, i: int) -> bool:
    return (
        three_black_crows(b, i - 1)
        and b.bull(i)
        and b.open[i] <= b.close[i - 1]
        and b.close[i] >= b.open[i - 3]
    )


def concealing_baby_swallow(b: Bars, i: int) -> bool:
    ks = (i - 3, i - 2)
    return (
        _down(b, i, 4)
        and all(b.bear(k) and b.body(k) >= b.rng(k) * 0.9 for k in ks)
        and b.bear(i - 1)
        and b.open[i - 1] < b.close[i - 2]
        and b.high[i - 1] > b.close[i - 2]
        and b.bear(i)
        and b.high[i] >= b.high[i - 1]
        and b.low[i] <= b.low[i - 1]
    )


C = tuple[float, float, float, float]


def _p(
    id_: str, name: str, side: Side, kind: Kind, about: str, shape: tuple[C, ...], rule: Rule
) -> Pattern:
    return Pattern(id_, name, side, len(shape), kind, about, shape, rule)


# Shapes: (open, high, low, close) on a 0-100 scale.
PATTERNS: tuple[Pattern, ...] = (
    _p(
        "hammer",
        "Hammer",
        "bull",
        "reversal",
        "Small body at the top, long lower shadow after a fall: sellers pushed down, buyers pushed it all back.",
        ((44, 48, 10, 47),),
        hammer,
    ),
    _p(
        "inverted_hammer",
        "Inverted Hammer",
        "bull",
        "reversal",
        "Small body at the bottom, long upper shadow after a fall: buyers tested higher prices.",
        ((40, 80, 38, 43),),
        inverted_hammer,
    ),
    _p(
        "hanging_man",
        "Hanging Man",
        "bear",
        "reversal",
        "Hammer shape after a rise: a warning that sellers are appearing.",
        ((74, 78, 40, 76),),
        hanging_man,
    ),
    _p(
        "shooting_star",
        "Shooting Star",
        "bear",
        "reversal",
        "Small body at the bottom, long upper shadow after a rise: the rally was rejected.",
        ((62, 95, 60, 60.5),),
        shooting_star,
    ),
    _p(
        "doji",
        "Doji",
        "neutral",
        "indecision",
        "Open and close almost equal: buyers and sellers in balance.",
        ((50, 66, 34, 50.5),),
        doji,
    ),
    _p(
        "dragonfly_doji",
        "Dragonfly Doji",
        "bull",
        "reversal",
        "Open = close = high with a long lower shadow: a strong rejection of lower prices.",
        ((70, 70.5, 25, 70),),
        dragonfly_doji,
    ),
    _p(
        "gravestone_doji",
        "Gravestone Doji",
        "bear",
        "reversal",
        "Open = close = low with a long upper shadow: a strong rejection of higher prices.",
        ((30, 75, 29.5, 30),),
        gravestone_doji,
    ),
    _p(
        "long_legged_doji",
        "Long-legged Doji",
        "neutral",
        "indecision",
        "A doji with long shadows both ways: big swings, no winner.",
        ((50, 90, 10, 50.5),),
        long_legged_doji,
    ),
    _p(
        "spinning_top",
        "Spinning Top",
        "neutral",
        "indecision",
        "Small body with shadows on both sides: momentum is fading.",
        ((47, 70, 28, 53),),
        spinning_top,
    ),
    _p(
        "high_wave",
        "High Wave",
        "neutral",
        "indecision",
        "Very long shadows around a small body: the market is confused.",
        ((44, 92, 8, 54),),
        high_wave,
    ),
    _p(
        "bullish_marubozu",
        "Bullish Marubozu",
        "bull",
        "continuation",
        "A full green body with no shadows: buyers in control all day.",
        ((15, 85, 15, 85),),
        bullish_marubozu,
    ),
    _p(
        "bearish_marubozu",
        "Bearish Marubozu",
        "bear",
        "continuation",
        "A full red body with no shadows: sellers in control all day.",
        ((85, 85, 15, 15),),
        bearish_marubozu,
    ),
    _p(
        "bullish_belt_hold",
        "Bullish Belt Hold",
        "bull",
        "reversal",
        "After a fall, opens at the low and closes near the high.",
        ((20, 82, 20, 78),),
        bullish_belt_hold,
    ),
    _p(
        "bearish_belt_hold",
        "Bearish Belt Hold",
        "bear",
        "reversal",
        "After a rise, opens at the high and closes near the low.",
        ((80, 80, 18, 22),),
        bearish_belt_hold,
    ),
    _p(
        "bullish_engulfing",
        "Bullish Engulfing",
        "bull",
        "reversal",
        "A green body that swallows the previous red body after a fall.",
        ((55, 58, 38, 40), (36, 72, 34, 70)),
        bullish_engulfing,
    ),
    _p(
        "bearish_engulfing",
        "Bearish Engulfing",
        "bear",
        "reversal",
        "A red body that swallows the previous green body after a rise.",
        ((45, 62, 42, 60), (64, 66, 28, 30)),
        bearish_engulfing,
    ),
    _p(
        "piercing_line",
        "Piercing Line",
        "bull",
        "reversal",
        "Opens below a long red candle and closes above its middle.",
        ((80, 82, 40, 42), (36, 70, 30, 66)),
        piercing_line,
    ),
    _p(
        "dark_cloud_cover",
        "Dark Cloud Cover",
        "bear",
        "reversal",
        "Opens above a long green candle and closes below its middle.",
        ((20, 60, 18, 58), (64, 70, 30, 34)),
        dark_cloud_cover,
    ),
    _p(
        "bullish_harami",
        "Bullish Harami",
        "bull",
        "reversal",
        "A small green body inside the previous long red body: selling is slowing.",
        ((80, 82, 20, 22), (44, 56, 40, 52)),
        bullish_harami,
    ),
    _p(
        "bearish_harami",
        "Bearish Harami",
        "bear",
        "reversal",
        "A small red body inside the previous long green body: buying is slowing.",
        ((20, 80, 18, 78), (58, 64, 46, 51)),
        bearish_harami,
    ),
    _p(
        "bullish_harami_cross",
        "Bullish Harami Cross",
        "bull",
        "reversal",
        "A doji inside the previous long red body after a fall.",
        ((80, 82, 20, 22), (50, 60, 40, 50.5)),
        bullish_harami_cross,
    ),
    _p(
        "bearish_harami_cross",
        "Bearish Harami Cross",
        "bear",
        "reversal",
        "A doji inside the previous long green body after a rise.",
        ((20, 80, 18, 78), (50, 60, 40, 50.5)),
        bearish_harami_cross,
    ),
    _p(
        "tweezer_bottom",
        "Tweezer Bottom",
        "bull",
        "reversal",
        "Two candles with the same low after a fall: a floor held twice.",
        ((60, 62, 25, 30), (32, 58, 25, 55)),
        tweezer_bottom,
    ),
    _p(
        "tweezer_top",
        "Tweezer Top",
        "bear",
        "reversal",
        "Two candles with the same high after a rise: a ceiling held twice.",
        ((40, 75, 38, 70), (68, 75, 42, 45)),
        tweezer_top,
    ),
    _p(
        "bullish_kicker",
        "Bullish Kicker",
        "bull",
        "reversal",
        "A red candle, then a green one that opens above its open: a sharp change of mood.",
        ((50, 52, 20, 22), (58, 90, 56, 88)),
        bullish_kicker,
    ),
    _p(
        "bearish_kicker",
        "Bearish Kicker",
        "bear",
        "reversal",
        "A green candle, then a red one that opens below its open: a sharp change of mood.",
        ((50, 80, 48, 78), (42, 44, 10, 12)),
        bearish_kicker,
    ),
    _p(
        "on_neck",
        "On-neck",
        "bear",
        "continuation",
        "In a fall, a small green candle closes at the previous low: the fall usually goes on.",
        ((80, 82, 38, 40), (30, 39, 28, 38)),
        on_neck,
    ),
    _p(
        "in_neck",
        "In-neck",
        "bear",
        "continuation",
        "Like on-neck, but closes just inside the red body: the fall usually goes on.",
        ((80, 82, 38, 40), (30, 44, 28, 43)),
        in_neck,
    ),
    _p(
        "thrusting",
        "Thrusting",
        "bear",
        "continuation",
        "In a fall, a green candle closes inside the red body but below its middle.",
        ((80, 82, 38, 40), (32, 56, 30, 55)),
        thrusting,
    ),
    _p(
        "homing_pigeon",
        "Homing Pigeon",
        "bull",
        "reversal",
        "Two red candles, the second inside the first: selling is drying up.",
        ((80, 82, 25, 28), (60, 64, 38, 42)),
        homing_pigeon,
    ),
    _p(
        "descending_hawk",
        "Descending Hawk",
        "bear",
        "reversal",
        "Two green candles, the second inside the first: buying is drying up.",
        ((20, 75, 18, 72), (40, 62, 38, 58)),
        descending_hawk,
    ),
    _p(
        "matching_low",
        "Matching Low",
        "bull",
        "reversal",
        "Two red candles closing at the same price: a support level.",
        ((75, 77, 28, 30), (48, 50, 28, 30)),
        matching_low,
    ),
    _p(
        "matching_high",
        "Matching High",
        "bear",
        "reversal",
        "Two green candles closing at the same price: a resistance level.",
        ((25, 72, 23, 70), (52, 72, 50, 70)),
        matching_high,
    ),
    _p(
        "bullish_separating_lines",
        "Bullish Separating Lines",
        "bull",
        "continuation",
        "In a rise, a red candle then a long green one from the same open.",
        ((50, 52, 32, 35), (50, 85, 49, 83)),
        bullish_separating_lines,
    ),
    _p(
        "bearish_separating_lines",
        "Bearish Separating Lines",
        "bear",
        "continuation",
        "In a fall, a green candle then a long red one from the same open.",
        ((50, 68, 48, 65), (50, 51, 15, 17)),
        bearish_separating_lines,
    ),
    _p(
        "bullish_meeting_lines",
        "Bullish Meeting Lines",
        "bull",
        "reversal",
        "A long red candle, then a long green one closing at the same price.",
        ((80, 82, 40, 42), (15, 43, 13, 42)),
        bullish_meeting_lines,
    ),
    _p(
        "bearish_meeting_lines",
        "Bearish Meeting Lines",
        "bear",
        "reversal",
        "A long green candle, then a long red one closing at the same price.",
        ((20, 60, 18, 58), (85, 87, 57, 58)),
        bearish_meeting_lines,
    ),
    _p(
        "morning_star",
        "Morning Star",
        "bull",
        "reversal",
        "Long red, a small candle below it, then a long green closing above the middle of the first.",
        ((85, 88, 45, 48), (36, 42, 30, 38), (42, 78, 40, 75)),
        morning_star,
    ),
    _p(
        "evening_star",
        "Evening Star",
        "bear",
        "reversal",
        "Long green, a small candle above it, then a long red closing below the middle of the first.",
        ((15, 55, 12, 52), (62, 70, 58, 64), (58, 60, 22, 25)),
        evening_star,
    ),
    _p(
        "morning_doji_star",
        "Morning Doji Star",
        "bull",
        "reversal",
        "A morning star whose middle candle is a doji: a stronger turn.",
        ((85, 88, 45, 48), (37, 42, 32, 37.3), (42, 78, 40, 75)),
        morning_doji_star,
    ),
    _p(
        "evening_doji_star",
        "Evening Doji Star",
        "bear",
        "reversal",
        "An evening star whose middle candle is a doji: a stronger turn.",
        ((15, 55, 12, 52), (63, 68, 58, 63.3), (58, 60, 22, 25)),
        evening_doji_star,
    ),
    _p(
        "bullish_abandoned_baby",
        "Bullish Abandoned Baby",
        "bull",
        "reversal",
        "A doji gapped below a red candle and the next green candle: rare and strong.",
        ((85, 88, 48, 50), (36, 40, 32, 36.3), (48, 80, 46, 78)),
        bullish_abandoned_baby,
    ),
    _p(
        "bearish_abandoned_baby",
        "Bearish Abandoned Baby",
        "bear",
        "reversal",
        "A doji gapped above a green candle and the next red candle: rare and strong.",
        ((15, 52, 12, 50), (64, 68, 60, 64.3), (52, 54, 20, 22)),
        bearish_abandoned_baby,
    ),
    _p(
        "three_white_soldiers",
        "Three White Soldiers",
        "bull",
        "reversal",
        "Three long green candles, each closing higher: steady buying.",
        ((15, 38, 13, 36), (30, 60, 28, 58), (52, 84, 50, 82)),
        three_white_soldiers,
    ),
    _p(
        "three_black_crows",
        "Three Black Crows",
        "bear",
        "reversal",
        "Three long red candles, each closing lower: steady selling.",
        ((85, 87, 62, 64), (70, 72, 40, 42), (48, 50, 16, 18)),
        three_black_crows,
    ),
    _p(
        "identical_three_crows",
        "Identical Three Crows",
        "bear",
        "reversal",
        "Three black crows, each opening at the previous close: panic selling.",
        ((85, 87, 62, 64), (64, 65, 40, 42), (42, 43, 16, 18)),
        identical_three_crows,
    ),
    _p(
        "three_inside_up",
        "Three Inside Up",
        "bull",
        "reversal",
        "A bullish harami confirmed by a green close above the first candle's open.",
        ((70, 72, 25, 28), (40, 50, 37, 47), (50, 82, 48, 78)),
        three_inside_up,
    ),
    _p(
        "three_inside_down",
        "Three Inside Down",
        "bear",
        "reversal",
        "A bearish harami confirmed by a red close below the first candle's open.",
        ((30, 75, 28, 72), (60, 64, 52, 54), (50, 52, 18, 22)),
        three_inside_down,
    ),
    _p(
        "three_outside_up",
        "Three Outside Up",
        "bull",
        "reversal",
        "A bullish engulfing confirmed by a higher green close.",
        ((50, 52, 38, 40), (36, 62, 34, 60), (60, 85, 58, 82)),
        three_outside_up,
    ),
    _p(
        "three_outside_down",
        "Three Outside Down",
        "bear",
        "reversal",
        "A bearish engulfing confirmed by a lower red close.",
        ((50, 62, 48, 60), (64, 66, 38, 40), (40, 42, 15, 18)),
        three_outside_down,
    ),
    _p(
        "upside_tasuki_gap",
        "Upside Tasuki Gap",
        "bull",
        "continuation",
        "In a rise, a gap up, then a red candle that does not close the gap.",
        ((20, 45, 18, 42), (52, 75, 50, 72), (66, 68, 47, 49)),
        upside_tasuki_gap,
    ),
    _p(
        "downside_tasuki_gap",
        "Downside Tasuki Gap",
        "bear",
        "continuation",
        "In a fall, a gap down, then a green candle that does not close the gap.",
        ((80, 82, 55, 58), (48, 50, 25, 28), (34, 53, 32, 51)),
        downside_tasuki_gap,
    ),
    _p(
        "bullish_tri_star",
        "Bullish Tri-Star",
        "bull",
        "reversal",
        "Three dojis, the middle one gapped below: rare bottom signal.",
        ((50, 56, 44, 50.3), (36, 41, 31, 36.3), (48, 54, 43, 48.3)),
        bullish_tri_star,
    ),
    _p(
        "bearish_tri_star",
        "Bearish Tri-Star",
        "bear",
        "reversal",
        "Three dojis, the middle one gapped above: rare top signal.",
        ((50, 56, 44, 50.3), (64, 69, 59, 64.3), (52, 57, 46, 52.3)),
        bearish_tri_star,
    ),
    _p(
        "two_crows",
        "Two Crows",
        "bear",
        "reversal",
        "After a long green candle, two red ones: the second closes inside the green body.",
        ((20, 62, 18, 60), (70, 74, 64, 66), (68, 70, 40, 42)),
        two_crows,
    ),
    _p(
        "upside_gap_two_crows",
        "Upside Gap Two Crows",
        "bear",
        "reversal",
        "Two red candles above a green one; the second swallows the first but stays above.",
        ((20, 62, 18, 60), (72, 75, 66, 68), (76, 78, 62, 64)),
        upside_gap_two_crows,
    ),
    _p(
        "advance_block",
        "Advance Block",
        "bear",
        "reversal",
        "Three green candles with shrinking bodies and growing upper shadows: the rise is tiring.",
        ((15, 45, 13, 42), (38, 66, 36, 58), (55, 86, 53, 66)),
        advance_block,
    ),
    _p(
        "deliberation",
        "Deliberation",
        "bear",
        "reversal",
        "Two long green candles, then a small one at the top: buyers hesitate.",
        ((15, 45, 13, 42), (40, 72, 38, 70), (71, 78, 69, 74)),
        deliberation,
    ),
    _p(
        "stick_sandwich",
        "Stick Sandwich",
        "bull",
        "reversal",
        "Red, green, red, with the two red candles closing at the same price: support.",
        ((60, 62, 38, 40), (45, 68, 43, 66), (70, 72, 38, 40)),
        stick_sandwich,
    ),
    _p(
        "unique_three_river",
        "Unique Three River",
        "bull",
        "reversal",
        "Long red, a red harami that makes a new low, then a small green below it.",
        ((85, 87, 40, 42), (60, 62, 25, 50), (44, 49, 42, 47)),
        unique_three_river,
    ),
    _p(
        "concealing_baby_swallow",
        "Concealing Baby Swallow",
        "bull",
        "reversal",
        "Two red marubozu, a red candle gapping down with an upper shadow, swallowed by a fourth red: selling exhausted.",
        ((85, 85, 62, 62), (60, 60, 40, 40), (34, 46, 30, 32), (48, 50, 24, 26)),
        concealing_baby_swallow,
    ),
    _p(
        "three_line_strike_bull",
        "Bullish Three-Line Strike",
        "bull",
        "continuation",
        "Three green candles, then one red that wipes them out: often a pause before more rise.",
        ((20, 38, 18, 36), (34, 56, 32, 54), (50, 74, 48, 72), (75, 77, 16, 18)),
        three_line_strike_bull,
    ),
    _p(
        "three_line_strike_bear",
        "Bearish Three-Line Strike",
        "bear",
        "continuation",
        "Three red candles, then one green that wipes them out: often a pause before more fall.",
        ((80, 82, 62, 64), (66, 68, 44, 46), (50, 52, 26, 28), (25, 84, 23, 82)),
        three_line_strike_bear,
    ),
    _p(
        "rising_three_methods",
        "Rising Three Methods",
        "bull",
        "continuation",
        "A long green candle, three small pullback candles inside it, then a long green breakout.",
        ((15, 60, 13, 58), (56, 58, 48, 50), (50, 53, 44, 46), (46, 52, 42, 49), (48, 85, 46, 82)),
        rising_three_methods,
    ),
    _p(
        "falling_three_methods",
        "Falling Three Methods",
        "bear",
        "continuation",
        "A long red candle, three small bounce candles inside it, then a long red breakdown.",
        ((85, 87, 40, 42), (44, 50, 42, 49), (48, 55, 46, 53), (53, 56, 48, 50), (52, 54, 15, 18)),
        falling_three_methods,
    ),
    _p(
        "mat_hold",
        "Mat Hold",
        "bull",
        "continuation",
        "A long green candle, a gap up and three small pullbacks that hold, then a new high.",
        ((15, 55, 13, 52), (62, 64, 56, 58), (58, 60, 52, 54), (54, 57, 50, 52), (53, 85, 51, 82)),
        mat_hold,
    ),
    _p(
        "bullish_breakaway",
        "Bullish Breakaway",
        "bull",
        "reversal",
        "After a fall that gaps lower, a long green candle closes back into the gap.",
        ((85, 87, 60, 62), (55, 57, 46, 48), (48, 50, 40, 42), (42, 44, 32, 34), (35, 60, 33, 58)),
        bullish_breakaway,
    ),
    _p(
        "bearish_breakaway",
        "Bearish Breakaway",
        "bear",
        "reversal",
        "After a rise that gaps higher, a long red candle closes back into the gap.",
        ((15, 40, 13, 38), (45, 54, 43, 52), (52, 60, 50, 58), (58, 68, 56, 66), (65, 67, 40, 42)),
        bearish_breakaway,
    ),
    _p(
        "ladder_bottom",
        "Ladder Bottom",
        "bull",
        "reversal",
        "Three falling red candles, a red one with an upper shadow, then a green gap up.",
        ((85, 87, 66, 68), (70, 72, 52, 54), (56, 58, 38, 40), (40, 52, 30, 32), (54, 78, 52, 76)),
        ladder_bottom,
    ),
)

BY_ID = {p.id: p for p in PATTERNS}
