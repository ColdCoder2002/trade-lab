"""Trending or range day, read from the opening range, where price closes after it, the
CPR width and India VIX. The thresholds are first guesses; the step 4 backtest sets them."""

from dataclasses import dataclass
from decimal import Decimal

HOLD = 2  # closes in a row outside the opening range for a breakout
NARROW_OR = Decimal("0.5")  # opening range at most half of the previous day's range
VIX_JUMP_PCT = Decimal(5)  # India VIX up this % or more today


@dataclass(frozen=True)
class DayType:
    kind: str  # FORMING, TREND_UP, TREND_DOWN, RANGE
    reasons: tuple[str, ...]


def classify(
    opening: tuple[int, int] | None,
    closes: list[int],
    prev_range: int | None,
    narrow_cpr: bool,
    vix_change_pct: Decimal | None,
) -> DayType:
    """`opening` = (high, low) of 09:15-09:30 in paise, `closes` = closes after 09:30."""
    if opening is None or not closes:
        return DayType("FORMING", ("Opening range forms until 09:30",))
    high, low = opening
    tail = closes[-HOLD:]
    up = len(tail) == HOLD and all(c > high for c in tail)
    down = len(tail) == HOLD and all(c < low for c in tail)
    if not (up or down):
        crossed = any(c > high for c in closes) and any(c < low for c in closes)
        if crossed:
            why = "Closed on both sides of the opening range"
        elif closes[-1] > high or closes[-1] < low:
            why = f"Needs {HOLD} closes in a row outside the opening range"
        else:
            why = "Inside the opening range"
        return DayType("RANGE", (why,))
    side = "above" if up else "below"
    reasons = [f"Last {HOLD} closes {side} the opening range"]
    support = []
    if prev_range and Decimal(high - low) <= NARROW_OR * prev_range:
        support.append("Narrow opening range")
    if narrow_cpr:
        support.append("Narrow CPR")
    if vix_change_pct is not None and vix_change_pct >= VIX_JUMP_PCT:
        support.append(f"India VIX up {vix_change_pct}%")
    if not support:
        return DayType("RANGE", (*reasons, "Weak breakout: wide range, wide CPR, calm VIX"))
    return DayType("TREND_UP" if up else "TREND_DOWN", (*reasons, *support))
