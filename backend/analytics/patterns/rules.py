"""The one trade rule the Pattern Lab (and the chart's pattern card) uses. Change it here only."""

from backend.analytics.patterns.stats import SWING_TARGET, Setup

STOP_PCT = 8.0  # stop-loss this far from the entry
MIN_TARGET_PCT = 5.0  # skip the trade when the target is closer (charges would eat it)
AFTER = 10  # candles: "what happened next" for every appearance

RULE = Setup(
    hold=0,
    entry="next_open",
    sl="pct",
    sl_value=STOP_PCT,
    target="swing",
    max_risk_atr=0,
    min_target_pct=MIN_TARGET_PCT,
)

RULE_TEXT = (
    "Buy at the next day's open (sell short after a bearish pattern). "
    f"Stop-loss {STOP_PCT:g}% away. "
    f"Target = the last swing high (low for bearish) of the {SWING_TARGET} candles before the "
    f"pattern; no trade when it is less than {MIN_TARGET_PCT:g}% away. "
    "The trade runs until the stop or the target is hit."
)
