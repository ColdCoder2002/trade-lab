"""Pattern Journal maths: one pattern signal traded the 4 ways (A1 / A2 / B1 / B2) on the daily
candles known so far. Worked out again each night, so a trade's state always follows from the
candles and the rules (nothing is edited by hand)."""

from collections.abc import Sequence
from dataclasses import dataclass, field, replace

from backend.analytics.patterns.costs import coster
from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.rules import APPROACHES, Code
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Hit, Trade, atr_of, attempt

FINAL = frozenset({"target", "stop", "trail", "time", "not_bought", "skipped"})


@dataclass(frozen=True)
class Way:
    """One approach on one signal. status: waiting (not bought yet) / running / target / stop /
    trail / time / not_bought (no breakout in time) / skipped (a rule said no: `skip`)."""

    status: str
    skip: str | None = None
    trade: Trade | None = None  # with its charges (cost_pct)
    stops: list[float | None] = field(default_factory=list)  # stop after each held day

    @property
    def final(self) -> bool:
        return self.status in FINAL


def work(b: Bars, ts: Sequence[int], pattern: str, end: int) -> dict[Code, Way]:
    """The 4 ways of trading `pattern` completed on candle `end` (bullish patterns only)."""
    p = BY_ID[pattern]
    hit = Hit(pattern, end - p.bars + 1, end, p.side)
    a = atr_of(b)
    cost = coster(ts)
    out: dict[Code, Way] = {}
    for code, setup in APPROACHES.items():
        trace: list[float | None] = []
        t = attempt(b, hit, setup, a, trace)
        if isinstance(t, Trade):
            t = replace(t, cost_pct=cost(t))
            status = "running" if t.outcome == "open" else t.outcome
            out[code] = Way(status, None, t, trace)
        elif t is None:
            out[code] = Way("waiting")
        elif t == "untriggered":
            out[code] = Way("not_bought", t)
        else:
            out[code] = Way("skipped", t)
    return out
