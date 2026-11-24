"""Signal Board score (version 1): how much evidence there is for a buy (or a sell) today.

score = 100 x (0.6 x breadth + 0.4 x strength)
- breadth: share of the 5 strategy families (trend, momentum, mean reversion, breakout, volume)
  with at least one fresh signal
- strength: sum over fresh signals of freshness x proven weight, 3 or more counts as full
- freshness: a signal that started on the last candle counts 1, then 0.8, 0.6, 0.4, 0.2
- proven weight: how the strategy did on this stock over its stored history
"""

from collections.abc import Sequence
from dataclasses import dataclass

SCORE_VERSION = 1
FAMILIES = ("trend", "momentum", "mean_reversion", "breakout", "volume")
FRESH_BARS = 5
FULL_STRENGTH = 3.0
MIN_TRADES = 5  # fewer closed trades than this: not enough history to judge


@dataclass(frozen=True)
class Proven:
    trades: int
    win_rate_pct: float
    profit_factor: float | None  # None: no losing trade
    return_pct: float
    buy_hold_pct: float | None


@dataclass(frozen=True)
class Hit:
    strategy_id: str
    family: str
    age: int  # candles since the signal started (0 = on the last candle)
    proven: Proven | None


def fresh_age(flags: Sequence[bool], window: int = FRESH_BARS) -> int | None:
    """Candles since the flag last turned on, if that happened within `window` candles.

    A flag that stays on (e.g. "close above SMA 200") is a signal only on the day it starts.
    """
    n = len(flags)
    for age in range(min(window, n)):
        i = n - 1 - age
        if flags[i] and (i == 0 or not flags[i - 1]):
            return age
    return None


def freshness(age: int) -> float:
    return round(max(0.0, 1 - age / FRESH_BARS), 4)


def proven_weight(p: Proven | None) -> float:
    """0.1 (lost money on this stock) to 1 (strong record); 0.5 when the record is too short."""
    if p is None or p.trades < MIN_TRADES:
        return 0.5
    pf = 3.0 if p.profit_factor is None else p.profit_factor
    w = 0.5 + (pf - 1) * 0.5  # PF 1 -> 0.5, PF 2 -> 1
    if p.return_pct <= 0:
        w = min(w, 0.3)
    return max(0.1, min(1.0, w))


def score(hits: Sequence[Hit]) -> int:
    if not hits:
        return 0
    families = {h.family for h in hits if h.family in FAMILIES}
    breadth = len(families) / len(FAMILIES)
    strength = min(
        1.0, sum(freshness(h.age) * proven_weight(h.proven) for h in hits) / FULL_STRENGTH
    )
    return round(100 * (0.6 * breadth + 0.4 * strength))
