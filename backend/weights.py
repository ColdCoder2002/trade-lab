"""Index weights for the heatmap.

NSE publishes weights only for the top 10 constituents. The rest share the remaining
weight equally until a full list is added (marked approximate). Weights drift with
price, so live weight = snapshot weight x (ltp / close on the snapshot day).
"""

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class WeightSnapshot:
    as_of: date
    source: str
    weights: dict[str, float]  # symbol -> % of index on as_of


SNAPSHOTS: dict[str, WeightSnapshot] = {
    "NIFTY50": WeightSnapshot(
        as_of=date(2026, 9, 30),
        source="NSE Indices factsheet top 10 (via paisamath.in, updated 2026-10-17)",
        weights={
            "HDFCBANK": 10.38,
            "ICICIBANK": 9.05,
            "RELIANCE": 7.58,
            "BHARTIARTL": 5.10,
            "LT": 4.20,
            "SBIN": 3.79,
            "AXISBANK": 3.37,
            "INFY": 3.35,
            "KOTAKBANK": 2.93,
            "M&M": 2.52,
        },
    ),
}


@dataclass(frozen=True)
class LiveWeight:
    symbol: str
    weight: float  # % of index, sums to 100 over the members given
    approx: bool


def live_weights(
    index: str,
    members: list[str],
    ltp: dict[str, float],
    close_on_as_of: dict[str, float],
) -> list[LiveWeight]:
    """Weights for `members`, drifted by price since the snapshot and renormalised."""
    snap = SNAPSHOTS.get(index)
    known = snap.weights if snap else {}
    listed = [s for s in members if s in known]
    rest = [s for s in members if s not in known]
    left = max(0.0, 100.0 - sum(known[s] for s in listed))
    each = left / len(rest) if rest else 0.0

    raw: dict[str, float] = {}
    for s in members:
        base = known.get(s, each)
        then, now = close_on_as_of.get(s), ltp.get(s)
        drift = now / then if then and now else 1.0
        raw[s] = base * drift
    total = sum(raw.values()) or 1.0
    return [LiveWeight(s, raw[s] / total * 100, s not in known) for s in members]
