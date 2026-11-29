"""Which bullish patterns really made money on one stock ("edge"), under the alert rule (B1).

For every bullish pattern: its closed trades over the whole stored history, after charges; the
same rule started after every day instead (the random-entry baseline: what the rule makes on
this stock anyway); and the last 5 years on their own. A pattern qualifies when it has at least
MIN_TRADES trades, makes money per trade, has a profit factor of at least MIN_PF, beats the
baseline, and made money over the last 5 years too (at least MIN_RECENT trades there). The
qualified ones rank by score = profit per trade x sqrt(trades): more trades, more trust.
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from math import sqrt

from backend.analytics.patterns.costs import coster
from backend.analytics.patterns.library import PATTERNS
from backend.analytics.patterns.rules import RULE
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Hit, Setup, Trade, atr_of, attempt, backtest, scan

EDGE_VERSION = 1  # bump when the rule or the conditions change (old rows are then recomputed)
MIN_TRADES = 8
MIN_PF = 1.5
RECENT_DAYS = 5 * 248  # trading days in about 5 years
MIN_RECENT = 2
TOP_N = 5
WARMUP = 20  # candles before the first baseline start (ATR and the swing need history)

BULLISH = tuple(p for p in PATTERNS if p.side == "bull")

# why a pattern does not qualify, in the order they are checked
FEW_TRADES = "few_trades"
LOSING = "losing"
LOW_PF = "low_pf"
NOT_BETTER = "not_better_than_random"
RECENT_WEAK = "recent_weak"


@dataclass(frozen=True)
class Edge:
    pattern: str
    trades: int  # closed
    wins: int
    avg: float  # profit per trade, % after charges
    avg_win: float | None
    avg_loss: float | None
    profit_factor: float | None  # None: no losing trade
    recent_trades: int
    recent_avg: float | None
    beats: float | None  # avg minus the random-entry baseline
    fails: tuple[str, ...]
    score: float
    rank: int | None = None  # 1..TOP_N for the qualified best

    @property
    def qualified(self) -> bool:
        return not self.fails

    @property
    def win_rate(self) -> float:
        return round(self.wins / self.trades * 100, 1) if self.trades else 0.0


@dataclass(frozen=True)
class EdgeSet:
    baseline: float | None  # the rule after any day: average % per trade after charges
    baseline_trades: int
    edges: list[Edge]  # every bullish pattern with at least one closed trade, best first

    @property
    def top(self) -> list[Edge]:
        return [e for e in self.edges if e.rank is not None]


def _avg(xs: Sequence[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def random_entry(b: Bars, s: Setup, ts: Sequence[int]) -> tuple[float | None, int]:
    """The rule started after every day (as if each candle were a one-candle pattern): its
    average closed trade after charges, and how many there were."""
    cost = coster(ts)
    a = atr_of(b)
    rets = []
    for i in range(WARMUP, len(b) - 1):
        t = attempt(b, Hit("any_day", i, i, "bull"), s, a)
        if isinstance(t, Trade) and t.outcome != "open":
            rets.append(replace(t, cost_pct=cost(t)).net_pct)
    return _avg(rets), len(rets)


def _fails(
    n: int, avg: float, pf: float | None, beats: float | None, rn: int, ravg: float | None
) -> tuple[str, ...]:
    out = []
    if n < MIN_TRADES:
        out.append(FEW_TRADES)
    if avg <= 0:
        out.append(LOSING)
    if pf is not None and pf < MIN_PF:
        out.append(LOW_PF)
    if beats is not None and beats <= 0:
        out.append(NOT_BETTER)
    if rn < MIN_RECENT or ravg is None or ravg <= 0:
        out.append(RECENT_WEAK)
    return tuple(out)


def edges(b: Bars, ts: Sequence[int], s: Setup = RULE) -> EdgeSet:
    base, base_n = random_entry(b, s, ts)
    res = backtest(b, s, BULLISH, cost=coster(ts), hits=scan(b, BULLISH))
    recent_from = len(b) - RECENT_DAYS
    out = []
    for pid, st in res.stats.items():
        if not st.trades:
            continue
        r = [t.net_pct for t in st.trades]
        wins = [x for x in r if x > 0]
        losses = [x for x in r if x <= 0]
        avg = sum(r) / len(r)
        lost = -sum(losses)
        pf = sum(wins) / lost if lost > 0 else None
        recent = [t.net_pct for t in st.trades if t.entry_i >= recent_from]
        ravg = _avg(recent)
        beats = None if base is None else avg - base
        fails = _fails(len(r), avg, pf, beats, len(recent), ravg)
        out.append(
            Edge(
                pattern=pid,
                trades=len(r),
                wins=len(wins),
                avg=round(avg, 2),
                avg_win=None if not wins else round(sum(wins) / len(wins), 2),
                avg_loss=None if not losses else round(sum(losses) / len(losses), 2),
                profit_factor=None if pf is None else round(pf, 2),
                recent_trades=len(recent),
                recent_avg=None if ravg is None else round(ravg, 2),
                beats=None if beats is None else round(beats, 2),
                fails=fails,
                score=round(avg * sqrt(len(r)), 3),
            )
        )
    out.sort(key=lambda e: (not e.qualified, -e.score, e.pattern))
    ranked = [replace(e, rank=k + 1) if e.qualified and k < TOP_N else e for k, e in enumerate(out)]
    return EdgeSet(None if base is None else round(base, 2), base_n, ranked)
