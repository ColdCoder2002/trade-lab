"""F&O intraday strategies, each a plain rule on 5-minute candles and levels (see
backend.fno.backtest.strategy). Adding one = a function + a line in ALL."""

from dataclasses import replace

from backend.fno.backtest.strategy import Strategy
from backend.fno.strategies.breakouts import BREAKOUTS
from backend.fno.strategies.first5 import FIRST5
from backend.fno.strategies.pairs import PAIRS
from backend.fno.strategies.patterns import PATTERNS
from backend.fno.strategies.reversal import REVERSAL
from backend.fno.strategies.trend import TREND

# They fire on the break itself, before the day type can turn to trend (it needs 2 closes).
BREAKOUT_KEYS = frozenset(
    {
        *("orb", "orb30", "first_hour", "inside_bar", "nr7", "cpr_breakout", "pivot_break"),
        *("donchian20", "bb_squeeze", "gap_go", "triangle", "afternoon_break", "expiry_orb"),
    }
)
ALL: tuple[Strategy, ...] = tuple(
    replace(s, kind="breakout") if s.key in BREAKOUT_KEYS else s
    for s in FIRST5 + BREAKOUTS + TREND + REVERSAL + PATTERNS + PAIRS
)
BY_KEY = {s.key: s for s in ALL}

# The leaderboard's groups (the first 5 sit with the family they belong to).
FIRST5_GROUP = {
    "orb": "Breakouts",
    "pdh_retest": "Breakouts",
    "rejection": "Reversal",
    "sweep": "Reversal",
    "vwap_pullback": "Trend",
}
GROUP: dict[str, str] = {
    **FIRST5_GROUP,
    **{s.key: "Breakouts" for s in BREAKOUTS},
    **{s.key: "Trend" for s in TREND},
    **{s.key: "Reversal" for s in REVERSAL},
    **{s.key: "Patterns" for s in PATTERNS},
    **{s.key: "Straddle" for s in PAIRS},
}
