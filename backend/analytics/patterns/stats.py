"""How each pattern did on one stock: every time it appeared, what happened next.

Entry: the next candle's open ("next_open"), or when price breaks the pattern's high (bull) /
low (bear) within `trigger_bars` candles ("breakout"; no break = not triggered).

Stop-loss (`sl`), for a bullish pattern (mirrored for bearish):
- pattern_atr: the pattern's low minus `buffer_atr` x ATR(14), at least `min_risk_atr` x ATR away
- pattern: the pattern's low
- swing: the lowest low of the last `SWING_SL` candles minus the buffer, same minimum
- atr: `sl_value` x ATR below the entry
- pct: `sl_value` % below the entry
- none: no stop
Trades whose stop is more than `max_risk_atr` x ATR away are skipped (0 = never skip).

Target (`target`): rr = `target_value` x the risk, atr = `target_value` x ATR, pct =
`target_value` %, swing = the highest high of the `SWING_TARGET` candles before the pattern
(no target when that is not above the entry), none.
`breakeven` moves the stop to the entry once price has gone 1R in favour (from the next candle).

Exit: stop or target, whichever comes first, else the close after `hold` candles (hold 0: no time
limit; a trade with neither hit by the last candle is "open"). With the swing target and no swing
above the entry the trade is not taken ("no_target"). Gaps fill at
the open; when the stop and the target are both inside one candle the stop counts.
Returns are in the pattern's direction (a fall is a win for a bearish pattern), before charges.
Neutral patterns are counted but not traded. ATR is read at the pattern's last candle.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from statistics import median
from typing import Literal

from backend.analytics.indicators.trend import atr as atr_series
from backend.analytics.patterns.library import PATTERNS, Pattern
from backend.analytics.patterns.shapes import Bars

Entry = Literal["next_open", "breakout"]
StopKind = Literal["pattern_atr", "pattern", "swing", "atr", "pct", "none"]
TargetKind = Literal["rr", "atr", "pct", "swing", "none"]
Outcome = Literal["target", "stop", "breakeven", "time", "open"]
Atr = Sequence[float | None]

SWING_SL = 10
SWING_TARGET = 20
ATR_N = 14


@dataclass(frozen=True)
class Setup:
    hold: int = 10
    entry: Entry = "next_open"
    sl: StopKind = "pattern_atr"
    sl_value: float = 1.5
    target: TargetKind = "rr"
    target_value: float = 2.0
    breakeven: bool = False
    trigger_bars: int = 3
    buffer_atr: float = 0.1
    min_risk_atr: float = 0.5
    max_risk_atr: float = 3.0
    min_target_pct: float = 0.0  # skip trades whose target is closer than this % (0 = never)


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
    outcome: Outcome
    stop: float | None = None  # initial stop
    target: float | None = None
    atr: float | None = None  # ATR at the pattern's last candle
    ambiguous: bool = False  # stop and target inside the same candle

    @property
    def bull(self) -> bool:
        return self.hit.side == "bull"

    @property
    def bars_held(self) -> int:
        return self.exit_i - self.entry_i + 1

    @property
    def r_multiple(self) -> float | None:
        if self.stop is None or self.stop == self.entry:
            return None
        return (self.exit - self.entry) / abs(self.entry - self.stop) * (1 if self.bull else -1)


Skip = Literal["neutral", "untriggered", "too_wide", "no_atr", "no_room", "no_target", "too_close"]


@dataclass
class Stats:
    pattern: str
    seen: int = 0
    trades: list[Trade] = field(default_factory=list)  # closed
    open: list[Trade] = field(default_factory=list)  # neither stop nor target hit yet
    skipped: dict[str, int] = field(default_factory=dict)  # reason -> count
    untriggered: int = 0
    too_wide: int = 0  # skipped: the stop was more than max_risk_atr x ATR away

    @property
    def wins(self) -> int:
        return sum(1 for t in self.trades if t.ret_pct > 0)

    def summary(self, baseline: float) -> dict[str, float | int | None]:
        r = [t.ret_pct for t in self.trades]
        n = len(r)
        gains = sum(x for x in r if x > 0)
        losses = -sum(x for x in r if x < 0)
        avg = sum(r) / n if n else None
        rs = [x for x in (t.r_multiple for t in self.trades) if x is not None]
        return {
            "seen": self.seen,
            "trades": n,
            "wins": self.wins,
            "losses": n - self.wins,
            "open": len(self.open),
            "untriggered": self.untriggered,
            "too_wide": self.too_wide,
            "win_rate": round(self.wins / n * 100, 1) if n else None,
            "avg_ret": round(avg, 2) if avg is not None else None,
            "median_ret": round(median(r), 2) if n else None,
            "best": round(max(r), 2) if n else None,
            "worst": round(min(r), 2) if n else None,
            "profit_factor": round(gains / losses, 2) if losses > 0 else None,
            "avg_mfe": round(sum(t.mfe_pct for t in self.trades) / n, 2) if n else None,
            "avg_mae": round(sum(t.mae_pct for t in self.trades) / n, 2) if n else None,
            "avg_r": round(sum(rs) / len(rs), 2) if rs else None,
            "avg_bars": round(sum(t.bars_held for t in self.trades) / n, 1) if n else None,
            "avg_win": round(sum(x for x in r if x > 0) / self.wins, 2) if self.wins else None,
            "avg_loss": round(sum(x for x in r if x <= 0) / (n - self.wins), 2)
            if n > self.wins
            else None,
            "edge": round(avg - baseline, 2) if avg is not None else None,
            "targets": sum(1 for t in self.trades if t.outcome == "target"),
            "stops": sum(1 for t in self.trades if t.outcome == "stop"),
            "breakevens": sum(1 for t in self.trades if t.outcome == "breakeven"),
            "time_exits": sum(1 for t in self.trades if t.outcome == "time"),
        }


def scan(b: Bars, patterns: tuple[Pattern, ...] = PATTERNS, start: int = 0) -> list[Hit]:
    """Every completed pattern from candle `start` on, oldest first."""
    out: list[Hit] = []
    for i in range(max(start, 0), len(b)):
        for p in patterns:
            if p.detect(b, i):
                out.append(Hit(p.id, i - p.bars + 1, i, p.side))
    return out


def atr_of(b: Bars) -> Atr:
    return atr_series(b.high, b.low, b.close, ATR_N)


def _pct(a: float, b: float, sign: int) -> float:
    return (b - a) / a * 100 * sign if a else 0.0


def _entry(b: Bars, h: Hit, s: Setup, hi: float, lo: float) -> tuple[int, float] | None:
    n = len(b)
    if s.entry == "next_open":
        return (h.end + 1, b.open[h.end + 1]) if h.end + 1 < n else None
    bull = h.side == "bull"
    for k in range(h.end + 1, min(n, h.end + 1 + s.trigger_bars)):
        if bull and b.high[k] > hi:
            return k, max(b.open[k], hi)
        if not bull and b.low[k] < lo:
            return k, min(b.open[k], lo)
    return None


def _stop(b: Bars, h: Hit, s: Setup, entry: float, a: float | None) -> float | Skip | None:
    """The initial stop, None for no stop, or why the trade is skipped."""
    if s.sl == "none":
        return None
    sign = 1 if h.side == "bull" else -1
    if s.sl == "pct":
        return entry * (1 - sign * s.sl_value / 100)
    if a is None or a <= 0:
        if s.sl == "pattern":
            a = 0.0
        else:
            return "no_atr"
    if s.sl == "atr":
        stop = entry - sign * s.sl_value * a
    else:
        first = h.start if s.sl != "swing" else max(0, h.end - SWING_SL + 1)
        lows, highs = b.low[first : h.end + 1], b.high[first : h.end + 1]
        level = min(lows) if sign > 0 else max(highs)
        if s.sl == "pattern":
            stop = level
        else:
            stop = level - sign * s.buffer_atr * a
            stop = (
                min(stop, entry - s.min_risk_atr * a)
                if sign > 0
                else max(stop, entry + s.min_risk_atr * a)
            )
    if (sign > 0 and stop >= entry) or (sign < 0 and stop <= entry):
        return "no_room"  # gapped through the stop before the entry
    if s.max_risk_atr and a and abs(entry - stop) > s.max_risk_atr * a:
        return "too_wide"
    return stop


def _target(
    b: Bars, h: Hit, s: Setup, entry: float, stop: float | None, a: float | None
) -> float | None:
    sign = 1 if h.side == "bull" else -1
    if s.target == "rr":
        return entry + sign * abs(entry - stop) * s.target_value if stop is not None else None
    if s.target == "atr":
        return entry + sign * s.target_value * a if a else None
    if s.target == "pct":
        return entry * (1 + sign * s.target_value / 100)
    if s.target == "swing":
        before = range(max(0, h.start - SWING_TARGET), h.start)
        if not before:
            return None
        level = max(b.high[k] for k in before) if sign > 0 else min(b.low[k] for k in before)
        return level if (level - entry) * sign > 0 else None
    return None


def _gap(entry: float, target: float) -> float:
    return abs(target - entry) / entry * 100


def target_gap(b: Bars, h: Hit, s: Setup, atr: Atr | None = None) -> float | None:
    """How far (% of the entry) the target is, for the "target too close" reason."""
    got = _entry(b, h, s, max(b.high[h.start : h.end + 1]), min(b.low[h.start : h.end + 1]))
    if got is None:
        return None
    entry = got[1]
    a = (atr if atr is not None else atr_of(b))[h.end]
    stop = _stop(b, h, s, entry, a)
    if isinstance(stop, str):
        return None
    target = _target(b, h, s, entry, stop, a)
    return round(_gap(entry, target), 2) if target is not None else None


def attempt(b: Bars, h: Hit, s: Setup, atr: Atr | None = None) -> Trade | Skip | None:
    """The trade after a pattern, why there is none, or None when there are too few candles."""
    if h.side == "neutral":
        return "neutral"
    bull = h.side == "bull"
    sign = 1 if bull else -1
    hi = max(b.high[h.start : h.end + 1])
    lo = min(b.low[h.start : h.end + 1])
    n = len(b)
    got = _entry(b, h, s, hi, lo)
    if got is None:
        return "untriggered" if s.entry == "breakout" and h.end + s.trigger_bars < n else None
    ei, entry = got
    last = ei + s.hold - 1 if s.hold else n - 1
    if last >= n:
        return None
    a = (atr if atr is not None else atr_of(b))[h.end]
    stop = _stop(b, h, s, entry, a)
    if isinstance(stop, str):
        return stop
    target = _target(b, h, s, entry, stop, a)
    if s.target == "swing" and target is None:
        return "no_target"
    if s.min_target_pct and target is not None and _gap(entry, target) < s.min_target_pct:
        return "too_close"
    cur = stop
    one_r = entry + sign * abs(entry - stop) if stop is not None else None
    moved = False
    best = worst = 0.0
    for k in range(ei, last + 1):
        best = max(best, _pct(entry, b.high[k] if bull else b.low[k], sign))
        worst = min(worst, _pct(entry, b.low[k] if bull else b.high[k], sign))
        hit_stop = cur is not None and (b.low[k] <= cur if bull else b.high[k] >= cur)
        hit_target = target is not None and (b.high[k] >= target if bull else b.low[k] <= target)
        if hit_stop and cur is not None:
            px = min(b.open[k], cur) if bull else max(b.open[k], cur)
            outcome: Outcome = "breakeven" if moved else "stop"
            ret = _pct(entry, px, sign)
            return Trade(
                h, ei, entry, k, px, ret, best, worst, outcome, stop, target, a, hit_target
            )
        if hit_target and target is not None:
            px = max(b.open[k], target) if bull else min(b.open[k], target)
            return Trade(
                h, ei, entry, k, px, _pct(entry, px, sign), best, worst, "target", stop, target, a
            )
        reached = one_r is not None and (b.high[k] >= one_r if bull else b.low[k] <= one_r)
        if s.breakeven and not moved and reached:
            cur, moved = entry, True
    px = b.close[last]
    end: Outcome = "time" if s.hold else "open"
    return Trade(h, ei, entry, last, px, _pct(entry, px, sign), best, worst, end, stop, target, a)


def trade(b: Bars, h: Hit, s: Setup, atr: Atr | None = None) -> Trade | None:
    """None: no trade (neutral, not triggered, skipped, or not enough candles after it)."""
    t = attempt(b, h, s, atr)
    return t if isinstance(t, Trade) else None


def after(b: Bars, h: Hit, n: int = 10) -> float | None:
    """Close-to-close move from the pattern's last candle to `n` candles later (or the last
    candle so far): did the stock go up or down after it. None when nothing came after."""
    k = min(h.end + n, len(b) - 1)
    return None if k <= h.end else _pct(b.close[h.end], b.close[k], 1)


def baseline(b: Bars, hold: int, start: int = 0) -> float:
    """Average `hold`-candle move from any open: what a pattern must beat (for longs)."""
    moves = [
        _pct(b.open[i], b.close[i + hold - 1], 1)
        for i in range(max(start, 1), len(b) - hold + 1)
        if b.open[i] > 0
    ]
    return sum(moves) / len(moves) if moves else 0.0


@dataclass
class Result:
    hits: list[Hit]
    stats: dict[str, Stats]
    trades: dict[tuple[str, int], Trade]  # (pattern, end) -> its trade
    skips: dict[tuple[str, int], Skip]  # (pattern, end) -> why it has no trade
    gaps: dict[tuple[str, int], float] = field(default_factory=dict)  # too_close: target % away


def backtest(b: Bars, s: Setup, patterns: tuple[Pattern, ...] = PATTERNS, start: int = 0) -> Result:
    hits = scan(b, patterns, start)
    stats = {p.id: Stats(p.id) for p in patterns}
    trades: dict[tuple[str, int], Trade] = {}
    skips: dict[tuple[str, int], Skip] = {}
    gaps: dict[tuple[str, int], float] = {}
    a = atr_of(b)
    for h in hits:
        st = stats[h.pattern]
        st.seen += 1
        t = attempt(b, h, s, a)
        if isinstance(t, Trade):
            (st.open if t.outcome == "open" else st.trades).append(t)
            trades[(h.pattern, h.end)] = t
            continue
        if t is not None:
            skips[(h.pattern, h.end)] = t
            st.skipped[t] = st.skipped.get(t, 0) + 1
        if t == "too_close" and (g := target_gap(b, h, s, a)) is not None:
            gaps[(h.pattern, h.end)] = g
        if t == "untriggered":
            st.untriggered += 1
        elif t == "too_wide":
            st.too_wide += 1
    return Result(hits, stats, trades, skips, gaps)


def state(b: Bars, h: Hit) -> Literal["confirmed", "triggered"]:
    """Confirmed at the close of its last candle; triggered once the next candle breaks it."""
    k = h.end + 1
    if k >= len(b) or h.side == "neutral":
        return "confirmed"
    hi = max(b.high[h.start : h.end + 1])
    lo = min(b.low[h.start : h.end + 1])
    broke = b.high[k] > hi if h.side == "bull" else b.low[k] < lo
    return "triggered" if broke else "confirmed"
