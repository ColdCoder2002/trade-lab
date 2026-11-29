"""Limits for the 7 pattern confirmations. Change them here only: the stored values are raw
measurements, so new limits apply to old patterns too."""

VOLUME_N = 20  # days in the average volume (the days before the pattern's last candle)
VOLUME_X = 1.5  # last candle's volume at least this many times that average

DELIVERY_N = 20
DELIVERY_X = 1.5  # delivered shares at least this many times their 20-day average

TREND_N = 200  # bullish: close above the 200-day average (bearish: below)

LEVEL_N = 60  # support = lowest low of the 60 days before the pattern (resistance: highest high)
LEVEL_PCT = 3.0  # the pattern's low (high) within 3% of it

RSI_N = 14
RSI_BULL_MAX = 40.0  # bullish: RSI(14) at most 40 (oversold side)
RSI_BEAR_MIN = 60.0  # bearish: at least 60

CANDLE_N = 14
CANDLE_X = 1.0  # last candle's range at least 1x the 14-day average range (ATR)

MARKET_N = 20  # bullish: Nifty 50 up over the last 20 days (bearish: down)
