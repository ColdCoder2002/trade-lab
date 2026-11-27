"""How each pattern did on one stock: every time it appeared, what happened next.

Entry: the next candle's open ("next_open"), or when price breaks the pattern's high (bull) /
low (bear) within `trigger_bars` candles ("breakout"; no break = not triggered).
Exit: after `hold` candles at the close ("hold"), or a stop at the other end of the pattern and
a target `rr` times the risk, whichever comes first, else at the close after `hold` candles
("stop_target"; when both are inside one candle the stop counts first).
Returns are in the pattern's direction (a fall is a win for a bearish pattern), before charges.
Neutral patterns are counted but not traded.
"""

from dataclasses import dataclass, field
from statistics import median
from typing import Literal

from backend.analytics.patterns.library import PATTERNS, Pattern
from backend.analytics.patterns.shapes import Bars

Entry = Literal["next_open", "breakout"]
Exit = Literal["hold", "stop_target"]


@dataclass(frozen=True)
class Setup:
    hold: int = 5
    entry: Entry = "next_open"
    exit: Exit = "hold"
    rr: float = 2.0
    trigger_bars: int = 3


@dataclass(frozen=True)
class Hit:
    pattern: str
    start: int  # first candle of the pattern
    end: int  # candle that completed it
    side: str


@dataclass(frozen=True)
class Trade:
    hit: Hit
    entry_i: int
    entry: float
    exit_i: int
    exit: float
    ret_pct: float  # in the pattern's direction
    mfe_pct: float  # best move in favour while held
    mae_pct: float  # worst move against while held (negative)
    outcome: Literal["target", "stop", "time"]


@dataclass
class Stats:
    pattern: str
    seen: int = 0
    trades: list[Trade] = field(default_factory=list)
    untriggered: int = 0

    @property
    def wins(self) -> int:
        return sum(1 for t in self.trades if t.ret_pct > 0)

    def summary(self, baseline: float) -> dict[str, float | int | None]:
        r = [t.ret_pct for t in self.trades]
        n = len(r)
        gains = sum(x for x in r if x > 0)
        losses = -sum(x for x in r if x < 0)
        avg = sum(r) / n if n else None
        return {
            "seen": self.seen,
            "trades": n,
            "untriggered": self.untriggered,
            "win_rate": round(self.wins / n * 100, 1) if n else None,
            "avg_ret": round(avg, 2) if avg is not None else None,
            "median_ret": round(median(r), 2) if n else None,
            "best": round(max(r), 2) if n else None,
            "worst": round(min(r), 2) if n else None,
            "profit_factor": round(gains / losses, 2) if losses > 0 else None,
            "avg_mfe": round(sum(t.mfe_pct for t in self.trades) / n, 2) if n else None,
            "avg_mae": round(sum(t.mae_pct for t in self.trades) / n, 2) if n else None,
            "edge": round(avg - baseline, 2) if avg is not None else None,
            "targets": sum(1 for t in self.trades if t.outcome == "target"),
            "stops": sum(1 for t in self.trades if t.outcome == "stop"),
        }


def scan(b: Bars, patterns: tuple[Pattern, ...] = PATTERNS, start: int = 0) -> list[Hit]:
    """Every completed pattern from candle `start` on, oldest first."""
    out: list[Hit] = []
    for i in range(max(start, 0), len(b)):
        for p in patterns:
            if p.detect(b, i):
                out.append(Hit(p.id, i - p.bars + 1, i, p.side))
    return out


def _pct(a: float, b: float, sign: int) -> float:
    return (b - a) / a * 100 * sign if a else 0.0


def trade(b: Bars, h: Hit, s: Setup) -> Trade | None:
    """None: no trade (neutral pattern, not triggered, or not enough candles after it)."""
    if h.side == "neutral":
        return None
    bull = h.side == "bull"
    sign = 1 if bull else -1
    hi = max(b.high[h.start : h.end + 1])
    lo = min(b.low[h.start : h.end + 1])
    n = len(b)
    if s.entry == "next_open":
        ei = h.end + 1
        if ei >= n:
            return None
        entry = b.open[ei]
    else:
        ei = -1
        entry = 0.0
        for k in range(h.end + 1, min(n, h.end + 1 + s.trigger_bars)):
            if bull and b.high[k] > hi:
                ei, entry = k, max(b.open[k], hi)
                break
            if not bull and b.low[k] < lo:
                ei, entry = k, min(b.open[k], lo)
                break
        if ei < 0:
            return None
    last = ei + s.hold - 1
    if last >= n:
        return None
    stop = lo if bull else hi
    risk = abs(entry - stop)
    target = entry + sign * risk * s.rr if risk > 0 else None
    best = worst = 0.0
    for k in range(ei, last + 1):
        best = max(best, _pct(entry, b.high[k] if bull else b.low[k], sign))
        worst = min(worst, _pct(entry, b.low[k] if bull else b.high[k], sign))
        if s.exit == "stop_target" and risk > 0 and target is not None:
            hit_stop = b.low[k] <= stop if bull else b.high[k] >= stop
            hit_target = b.high[k] >= target if bull else b.low[k] <= target
            if hit_stop:
                px = min(b.open[k], stop) if bull else max(b.open[k], stop)
                return Trade(h, ei, entry, k, px, _pct(entry, px, sign), best, worst, "stop")
            if hit_target:
                px = max(b.open[k], target) if bull else min(b.open[k], target)
                return Trade(h, ei, entry, k, px, _pct(entry, px, sign), best, worst, "target")
    px = b.close[last]
    return Trade(h, ei, entry, last, px, _pct(entry, px, sign), best, worst, "time")


def baseline(b: Bars, hold: int, start: int = 0) -> float:
    """Average `hold`-candle move from any open: what a pattern must beat (for longs)."""
    moves = [
        _pct(b.open[i], b.close[i + hold - 1], 1)
        for i in range(max(start, 1), len(b) - hold + 1)
        if b.open[i] > 0
    ]
    return sum(moves) / len(moves) if moves else 0.0


def backtest(
    b: Bars, s: Setup, patterns: tuple[Pattern, ...] = PATTERNS, start: int = 0
) -> tuple[list[Hit], dict[str, Stats]]:
    hits = scan(b, patterns, start)
    stats = {p.id: Stats(p.id) for p in patterns}
    for h in hits:
        st = stats[h.pattern]
        st.seen += 1
        t = trade(b, h, s)
        if t is None:
            if h.side != "neutral" and s.entry == "breakout" and h.end + s.trigger_bars < len(b):
                st.untriggered += 1
            continue
        st.trades.append(t)
    return hits, stats


def state(b: Bars, h: Hit) -> Literal["confirmed", "triggered"]:
    """Confirmed at the close of its last candle; triggered once the next candle breaks it."""
    k = h.end + 1
    if k >= len(b) or h.side == "neutral":
        return "confirmed"
    hi = max(b.high[h.start : h.end + 1])
    lo = min(b.low[h.start : h.end + 1])
    broke = b.high[k] > hi if h.side == "bull" else b.low[k] < lo
    return "triggered" if broke else "confirmed"
