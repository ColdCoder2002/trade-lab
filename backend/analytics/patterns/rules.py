"""The trade rules for candlestick patterns (Pattern Lab, chart cards, journal, alerts).
Change them here only. Fixed before testing and the same for every stock and pattern.

Entry A: the next day's open. Entry B: price crosses the pattern's high within 2 days (skip when
the fill is more than 1 ATR above it). Stop: the pattern's low - 0.2 ATR (skip when it is more
than 3 ATR away). Exit 1: 2R, or the last swing high when nearer (skip under 1.5R), 15 days at
most. Exit 2: from +1R the stop moves to the entry, then trails 2 ATR behind the best price,
30 days at most. Bullish patterns only; bearish ones are shown, not traded.
"""

from dataclasses import dataclass, replace
from typing import Literal

from backend.analytics.patterns.stats import Setup

Code = Literal["A1", "A2", "B1", "B2"]

TRIGGER_DAYS = 2  # entry B: the pattern's high must break within this many days
MAX_GAP_ATR = 1.0  # entry B: skip when the fill is more than this many ATR above the high
SL_BUFFER_ATR = 0.2  # stop = pattern low - this many ATR
MAX_RISK_ATR = 3.0  # skip when the stop is further than this many ATR
TARGET_R = 2.0  # exit 1: target in R (or the swing high when nearer)
MIN_TARGET_R = 1.5  # exit 1: skip when the target is under this many R
TARGET_DAYS = 15  # exit 1: time exit
TRAIL_ATR = 2.0  # exit 2: trailing distance from the best price
TRAIL_DAYS = 30  # exit 2: time exit
AFTER = 10  # candles: "what happened next" for every appearance


def _setup(entry: Literal["next_open", "breakout"], trail: bool) -> Setup:
    base = Setup(
        entry=entry,
        sl="pattern_atr",
        buffer_atr=SL_BUFFER_ATR,
        min_risk_atr=0.0,
        max_risk_atr=MAX_RISK_ATR,
        trigger_bars=TRIGGER_DAYS,
        max_gap_atr=MAX_GAP_ATR if entry == "breakout" else 0.0,
        long_only=True,
    )
    if trail:
        return replace(base, hold=TRAIL_DAYS, target="none", trail_atr=TRAIL_ATR)
    return replace(
        base,
        hold=TARGET_DAYS,
        target="rr_swing",
        target_value=TARGET_R,
        min_target_r=MIN_TARGET_R,
    )


APPROACHES: dict[Code, Setup] = {
    "A1": _setup("next_open", trail=False),
    "A2": _setup("next_open", trail=True),
    "B1": _setup("breakout", trail=False),
    "B2": _setup("breakout", trail=True),
}
ALERTS: Code = "B1"  # Telegram alerts and the chart's pattern card use this one
RULE = APPROACHES[ALERTS]


@dataclass(frozen=True)
class About:
    code: Code
    name: str
    how: str


ABOUT: tuple[About, ...] = (
    About("A1", "Open + Target", "Buy at the next day's open. Sell at the target or the SL."),
    About(
        "A2",
        "Open + Trailing",
        "Buy at the next day's open. No target: the SL moves up behind the price.",
    ),
    About(
        "B1",
        "Breakout + Target",
        "Buy only when the price crosses the pattern's high (within 2 days). "
        "Sell at the target or the SL.",
    ),
    About(
        "B2",
        "Breakout + Trailing",
        "Buy only when the price crosses the pattern's high (within 2 days). "
        "No target: the SL moves up behind the price.",
    ),
)

RULE_TEXT = (
    f"Stop-loss just under the pattern's low ({SL_BUFFER_ATR:g} ATR below it). "
    f"Target = {TARGET_R:g}x the risk, or the last swing high when nearer; no trade when it is "
    f"under {MIN_TARGET_R:g}R; sold after {TARGET_DAYS} days if neither is hit. "
    f"Trailing: from +1R the stop moves to the entry, then {TRAIL_ATR:g} ATR behind the best "
    f"price, {TRAIL_DAYS} days at most. Breakout buys need the high crossed within "
    f"{TRIGGER_DAYS} days and are skipped after a gap of more than {MAX_GAP_ATR:g} ATR. "
    "Bullish patterns only. ₹1,00,000 a trade; returns are after charges and slippage."
)
