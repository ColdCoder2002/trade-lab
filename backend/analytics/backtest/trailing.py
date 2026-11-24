"""Stops that move with the trade: trailing rules and breakeven.

The engine checks the current stop inside a bar first and only then calls `next_stop`
with that bar, so a new high never protects the bar that made it. Stops only move in
the trade's favour.
"""

from dataclasses import dataclass
from decimal import Decimal

from backend.analytics.backtest.charges import paise
from backend.analytics.backtest.types import Candle, Side
from backend.analytics.strategy.risk import (
    AtrTrail,
    Breakeven,
    IndicatorExitTrail,
    IndicatorLevelTrail,
    PctTrail,
    PointsTrail,
    StepTrail,
    Trailing,
)


def _d(v: float) -> Decimal:
    return Decimal(repr(v))


@dataclass
class TrailState:
    side: Side
    entry: Decimal
    initial_stop: Decimal | None
    peak: Decimal  # best high (long) / lowest low (short) or close, per basis

    @property
    def sign(self) -> int:
        return 1 if self.side == "long" else -1

    def gain_pct(self) -> Decimal:
        return (self.peak - self.entry) * self.sign / self.entry * 100

    def update_peak(self, bar: Candle, basis: str) -> None:
        if self.side == "long":
            ref = bar.high if basis == "high" else bar.close
            self.peak = max(self.peak, ref)
        else:
            ref = bar.low if basis == "high" else bar.close
            self.peak = min(self.peak, ref)


def candidate(
    rule: Trailing, st: TrailState, *, atr: float | None, level: float | None, close: Decimal
) -> Decimal | None:
    """Where the trailing rule wants the stop now (None = no opinion this bar)."""
    if isinstance(rule, IndicatorExitTrail) or st.gain_pct() < _d(rule.activation_pct):
        return None
    s = st.sign
    if isinstance(rule, PctTrail):
        return paise(st.peak * (1 - s * _d(rule.value) / 100))
    if isinstance(rule, PointsTrail):
        return paise(st.peak - s * _d(rule.value))
    if isinstance(rule, AtrTrail):
        return None if atr is None else paise(st.peak - s * _d(rule.value) * _d(atr))
    if isinstance(rule, IndicatorLevelTrail):
        if level is None:
            return None
        lv = paise(_d(level))
        return lv if (close - lv) * s > 0 else None  # only while the line is on the right side
    if not isinstance(rule, StepTrail) or st.initial_stop is None:
        return None
    steps = int(st.gain_pct() // _d(rule.value))
    return paise(st.initial_stop + s * steps * _d(rule.lift) / 100 * st.entry) if steps else None


def breakeven_stop(rule: Breakeven, st: TrailState, charges_per_share: Decimal) -> Decimal | None:
    if st.gain_pct() < _d(rule.trigger_pct):
        return None
    extra = charges_per_share if rule.plus_charges else Decimal(0)
    return paise(st.entry + st.sign * extra)


def tighter(side: Side, old: Decimal | None, new: Decimal | None) -> Decimal | None:
    """The stop closer to price in the trade's favour (never loosens)."""
    if new is None:
        return old
    if old is None:
        return new
    return max(old, new) if side == "long" else min(old, new)
