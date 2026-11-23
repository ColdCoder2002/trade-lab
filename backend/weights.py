"""Index weights for the heatmap.

A snapshot of free-float weights per index; members missing from a snapshot share the
remaining weight equally (marked approximate). Weights drift with price, so
live weight = snapshot weight x (ltp / close on the snapshot day), renormalised.
Refresh the snapshot after index rebalancing (NSE: March and September).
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
        as_of=date(2026, 11, 18),
        source="NSE / 1 Finance Research, free-float weights of all 50 (provided by the owner)",
        weights={
            "HDFCBANK": 10.62,
            "ICICIBANK": 9.84,
            "RELIANCE": 7.81,
            "BHARTIARTL": 5.55,
            "LT": 4.17,
            "SBIN": 4.01,
            "INFY": 3.37,
            "AXISBANK": 3.35,
            "KOTAKBANK": 3.12,
            "BAJFINANCE": 2.61,
            "M&M": 2.57,
            "ITC": 2.45,
            "ETERNAL": 2.28,
            "TCS": 2.09,
            "SUNPHARMA": 1.70,
            "TITAN": 1.65,
            "HINDUNILVR": 1.51,
            "MARUTI": 1.41,
            "BSE": 1.32,
            "NTPC": 1.31,
            "ADANIPORTS": 1.28,
            "TATASTEEL": 1.27,
            "ULTRACEMCO": 1.26,
            "BEL": 1.21,
            "HCLTECH": 1.21,
            "SHRIRAMFIN": 1.16,
            "HINDALCO": 1.12,
            "JSWSTEEL": 1.09,
            "INDIGO": 1.07,
            "POWERGRID": 1.01,
            "ASIANPAINT": 1.00,
            "GRASIM": 0.99,
            "BAJAJ-AUTO": 0.99,
            "TECHM": 0.95,
            "BAJAJFINSV": 0.93,
            "EICHERMOT": 0.91,
            "TRENT": 0.91,
            "COALINDIA": 0.80,
            "NESTLEIND": 0.79,
            "ADANIENT": 0.78,
            "APOLLOHOSP": 0.78,
            "ONGC": 0.75,
            "DRREDDY": 0.73,
            "SBILIFE": 0.69,
            "CIPLA": 0.68,
            "JIOFIN": 0.66,
            "MAXHEALTH": 0.65,
            "TATACONSUM": 0.63,
            "HDFCLIFE": 0.53,
            "TMPV": 0.40,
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
