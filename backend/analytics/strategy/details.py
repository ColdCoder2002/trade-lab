"""How each built-in strategy works, shown on demand in the strategy picker.

Each entry has four lines: idea, buy rule, sell rule, and when it works or fails.
"""

DETAILS: dict[str, str] = {
    "sma-50-200-cross": (
        "Idea: the 50-day average shows the medium-term trend, the 200-day the long-term one. "
        "When the faster line rises above the slower one, a long uptrend may be starting.\n"
        "Buy: SMA 50 crosses above SMA 200 (golden cross).\n"
        "Sell: SMA 50 crosses below SMA 200 (death cross).\n"
        "Works in long, strong trends; very few trades. Signals come late and it loses in "
        "sideways markets that cross back and forth."
    ),
    "ema-20-50-cross": (
        "Idea: EMAs weight recent prices more, so they react faster than SMAs. EMA 20 above "
        "EMA 50 means recent prices are stronger than the last couple of months.\n"
        "Buy: EMA 20 crosses above EMA 50.\nSell: EMA 20 crosses below EMA 50.\n"
        "Good for swing trends lasting weeks; gives false signals in choppy ranges."
    ),
    "ema-9-21-cross": (
        "Idea: a fast crossover for short swings and intraday trends.\n"
        "Buy: EMA 9 crosses above EMA 21.\nSell: EMA 9 crosses below EMA 21.\n"
        "Catches moves early but trades often; charges and whipsaws hurt in flat markets."
    ),
    "ema-12-26-cross": (
        "Idea: the same two EMAs that make the MACD line; their cross is the MACD zero cross.\n"
        "Buy: EMA 12 crosses above EMA 26.\nSell: EMA 12 crosses below EMA 26.\n"
        "A middle ground between the 9/21 and 20/50 crosses."
    ),
    "sma-20-50-cross": (
        "Idea: simple averages of the last 20 and 50 candles; slower and smoother than EMAs.\n"
        "Buy: SMA 20 crosses above SMA 50.\nSell: SMA 20 crosses below SMA 50.\n"
        "Fewer false signals than EMA crosses, but later entries and exits."
    ),
    "dema-20-50-cross": (
        "Idea: DEMA (double EMA) removes much of an EMA's lag, so crosses come earlier.\n"
        "Buy: DEMA 20 crosses above DEMA 50.\nSell: DEMA 20 crosses below DEMA 50.\n"
        "Earlier signals than EMA crosses; also more sensitive to noise."
    ),
    "tema-10-30-cross": (
        "Idea: TEMA (triple EMA) has even less lag than DEMA and hugs price closely.\n"
        "Buy: TEMA 10 crosses above TEMA 30.\nSell: TEMA 10 crosses below TEMA 30.\n"
        "Very responsive; expect many trades. Best in clean, fast trends."
    ),
    "hma-9-21-cross": (
        "Idea: the Hull MA is built to be both smooth and fast.\n"
        "Buy: HMA 9 crosses above HMA 21.\nSell: HMA 9 crosses below HMA 21.\n"
        "Quick reversals are caught early; sideways markets cause frequent flips."
    ),
    "price-sma-200": (
        "Idea: the 200-day average is the classic long-term trend line used by big funds.\n"
        "Buy: the close crosses above SMA 200.\nSell: the close crosses below SMA 200.\n"
        "Keeps you out of long bear markets; many small losses when price hovers near the line."
    ),
    "price-ema-50": (
        "Idea: stay long while price holds above its 50-candle EMA (medium-term trend).\n"
        "Buy: the close crosses above EMA 50.\nSell: the close crosses below EMA 50.\n"
        "Simple trend following; whipsaws around the line in ranges."
    ),
    "ema-20-pullback": (
        "Idea: in an uptrend, buy the dip instead of the breakout.\n"
        "Buy: price is above EMA 200 (uptrend) and the close crosses back above EMA 20 after a "
        "dip.\nSell: the close falls below EMA 50, or the 2 x ATR stop / 3 x ATR trailing "
        "stop is hit.\n"
        "Better entry prices than breakouts; fails when the dip turns into a trend change."
    ),
    "triple-ema-9-21-55": (
        "Idea: three EMAs lined up (9 above 21 above 55) mean short, medium and longer trends "
        "all agree.\n"
        "Buy: EMA 9 crosses above EMA 21 while EMA 21 is above EMA 55.\n"
        "Sell: EMA 9 crosses below EMA 21.\n"
        "Filters out crosses against the bigger trend; fewer but cleaner trades."
    ),
    "hma-turn": (
        "Idea: instead of a cross, watch the direction of one fast Hull MA.\n"
        "Buy: HMA 20 turns up (higher than on the previous candle).\n"
        "Sell: HMA 20 turns down.\n"
        "Very early turns; many trades in noisy markets."
    ),
    "vwma-sma-20": (
        "Idea: VWMA weights prices by volume. If it is above the plain SMA, the up days had "
        "more volume, so buyers are in control.\n"
        "Buy: VWMA 20 crosses above SMA 20.\nSell: VWMA 20 crosses below SMA 20.\n"
        "Adds volume confirmation; the two lines are close, so it can flip often."
    ),
    "macd-signal-cross": (
        "Idea: MACD = EMA 12 - EMA 26 (momentum); its 9-period EMA is the signal line.\n"
        "Buy: MACD crosses above the signal line.\nSell: MACD crosses below the signal line.\n"
        "Classic momentum timing; many false crosses in sideways markets."
    ),
    "macd-zero-cross": (
        "Idea: MACD above zero means EMA 12 is above EMA 26, i.e. momentum is positive.\n"
        "Buy: MACD crosses above zero.\nSell: MACD crosses below zero.\n"
        "Slower and steadier than the signal-line cross."
    ),
    "macd-ema-200": (
        "Idea: take MACD buy signals only in a long-term uptrend, and only after a pullback "
        "(MACD still below zero).\n"
        "Buy: MACD crosses above its signal below zero while the close is above EMA 200.\n"
        "Sell: MACD crosses below its signal, or the 2 x ATR stop.\n"
        "A popular filtered version; fewer trades with a better hit rate."
    ),
    "macd-rsi": (
        "Idea: two momentum tools must agree before buying.\n"
        "Buy: MACD crosses above its signal while RSI 14 is above 50.\n"
        "Sell: MACD crosses below its signal.\n"
        "Filters weak MACD crosses; can still enter late in a move."
    ),
    "supertrend-10-3": (
        "Idea: Supertrend draws a line 3 x ATR(10) away from price that flips sides when the "
        "trend changes.\n"
        "Buy: the close moves above the Supertrend line (it turns green).\n"
        "Sell: the close moves below the line (it turns red).\n"
        "Rides trends well; gives back profit at each flip and whipsaws in ranges."
    ),
    "supertrend-ema-200": (
        "Idea: Supertrend buy signals, but only when the long-term trend is up.\n"
        "Buy: the close flips above Supertrend while above EMA 200.\n"
        "Sell: the close flips below Supertrend.\n"
        "Skips counter-trend buys in bear markets."
    ),
    "parabolic-sar": (
        "Idea: Wilder's SAR dots trail price and speed up as the trend continues; when price "
        "touches them the trend is assumed to reverse.\n"
        "Buy: the close crosses above the SAR.\nSell: the close crosses below the SAR.\n"
        "Good trailing exit in trends; constant flipping in sideways markets."
    ),
    "adx-dmi": (
        "Idea: +DI and -DI measure buying and selling pressure; ADX measures trend strength.\n"
        "Buy: +DI crosses above -DI while ADX is above 20 (a trend exists).\n"
        "Sell: +DI crosses below -DI.\n"
        "Avoids most trades in weak, trendless markets."
    ),
    "adx-ema-trend": (
        "Idea: buy strength only when the trend is clearly strong.\n"
        "Buy: the close crosses above EMA 20, ADX is above 25 and +DI is above -DI.\n"
        "Sell: the close crosses below EMA 20.\n"
        "Fewer, stronger-trend trades; exits quickly on a close below EMA 20."
    ),
    "aroon-cross": (
        "Idea: Aroon Up / Down measure how recently the 25-candle high / low happened. New highs "
        "recently = uptrend.\n"
        "Buy: Aroon Up crosses above Aroon Down.\nSell: Aroon Up crosses below Aroon Down.\n"
        "Spots new trends early; noisy in ranges."
    ),
    "ichimoku-tk-cross": (
        "Idea: Ichimoku's Tenkan (9) and Kijun (26) lines are mid-points of recent ranges; the "
        "cloud shows support / resistance.\n"
        "Buy: Tenkan crosses above Kijun while price is above the cloud.\n"
        "Sell: Tenkan crosses below Kijun.\n"
        "A full trend system popular in Japan; slow on daily charts."
    ),
    "ichimoku-cloud-breakout": (
        "Idea: the Ichimoku cloud acts as a support / resistance zone.\n"
        "Buy: the close breaks above the top of the cloud.\n"
        "Sell: the close falls below the bottom of the cloud.\n"
        "Few, big-trend trades; the wide cloud means large give-backs before exit."
    ),
    "rsi-30-70": (
        "Idea: RSI (0-100) measures recent gains vs losses. Below 30 = oversold, above 70 = "
        "overbought.\n"
        "Buy: RSI 14 rises back above 30.\nSell: RSI 14 reaches 70, or the 8% stop-loss.\n"
        "Works in ranges; in strong downtrends RSI can stay oversold for long."
    ),
    "rsi-2-connors": (
        "Idea: Larry Connors' short-term reversal: very short RSI dips in an uptrend tend to "
        "bounce within days.\n"
        "Buy: close above SMA 200 and RSI 2 below 10.\nSell: the close goes above SMA 5.\n"
        "High win rate, short holds; rare big losses if a dip keeps falling (no stop by default)."
    ),
    "rsi-50-momentum": (
        "Idea: RSI above 50 means gains outweigh losses, i.e. momentum is up.\n"
        "Buy: RSI 14 crosses above 50.\nSell: RSI 14 crosses below 50.\n"
        "Simple momentum filter; many crosses when RSI hovers near 50."
    ),
    "rsi-trend-pullback": (
        "Idea: in an uptrend RSI usually stays above 40, so a turn up from 40 is a buyable dip.\n"
        "Buy: close above EMA 200 and RSI 14 crosses above 40.\n"
        "Sell: RSI reaches 75, or the close falls below EMA 200.\n"
        "Buys dips with the trend; misses strong trends that never dip to 40."
    ),
    "stochastic-oversold": (
        "Idea: the stochastic shows where the close sits in the recent high-low range (0-100).\n"
        "Buy: %K crosses above %D while below 20 (oversold).\n"
        "Sell: %K crosses below %D above 80, or the 6% stop-loss.\n"
        "Good for range-bound stocks; early buys in downtrends."
    ),
    "stoch-rsi": (
        "Idea: the stochastic formula applied to RSI, so it moves faster than either.\n"
        "Buy: %K crosses above %D below 20.\nSell: %K reaches 80, or the 6% stop-loss.\n"
        "Very sensitive; many signals, best on calm, ranging stocks."
    ),
    "cci-reversal": (
        "Idea: CCI measures how far price is from its average; below -100 is stretched low.\n"
        "Buy: CCI 20 rises back above -100.\nSell: CCI reaches +100, or the 6% stop-loss.\n"
        "Mean-reversion in ranges; weak in strong downtrends."
    ),
    "cci-breakout": (
        "Idea: Lambert's original use of CCI: a jump above +100 starts a new trend.\n"
        "Buy: CCI 20 crosses above +100.\nSell: CCI falls below zero.\n"
        "Catches breakouts; false starts when the jump fades."
    ),
    "williams-r": (
        "Idea: Williams %R is an upside-down stochastic (-100 to 0). Below -80 = oversold.\n"
        "Buy: %R rises above -80.\nSell: %R reaches -20, or the 6% stop-loss.\n"
        "Short swings in ranges."
    ),
    "roc-zero-cross": (
        "Idea: Rate of Change = % change vs 12 candles ago. Positive means price is higher than "
        "it was.\n"
        "Buy: ROC 12 turns positive.\nSell: ROC 12 turns negative.\n"
        "Simple momentum; reacts to every swing."
    ),
    "awesome-zero-cross": (
        "Idea: Bill Williams' Awesome Oscillator = SMA 5 - SMA 34 of the candle mid-price.\n"
        "Buy: AO crosses above zero.\nSell: AO crosses below zero.\n"
        "Medium-speed momentum; lags at turns."
    ),
    "bollinger-bounce": (
        "Idea: Bollinger Bands sit 2 standard deviations around SMA 20; closes outside them are "
        "unusual and tend to come back.\n"
        "Buy: the close comes back above the lower band.\n"
        "Sell: the close reaches the middle band (SMA 20), or the 5% stop-loss.\n"
        "Good in ranges; in a crash price can walk down the lower band."
    ),
    "bollinger-breakout": (
        "Idea: a close above the upper band shows a strong burst of buying (volatility "
        "expansion).\n"
        "Buy: the close crosses above the upper band.\n"
        "Sell: the close falls below the middle band, or the 3 x ATR trail (after +5%).\n"
        "Rides strong moves; many false breakouts in quiet markets."
    ),
    "bollinger-rsi": (
        "Idea: two oversold signals together make a stronger bounce setup.\n"
        "Buy: close below the lower band and RSI 14 under 30.\n"
        "Sell: the close goes above the middle band, or the 5% stop-loss.\n"
        "Rare signals with a good bounce rate; the stop matters in crashes."
    ),
    "bollinger-squeeze": (
        "Idea: when Bollinger Bands shrink inside the Keltner Channel (a squeeze), volatility is "
        "low and a big move often follows (TTM squeeze idea).\n"
        "Buy: the first close above the upper band right after a squeeze.\n"
        "Sell: the close falls below the middle band.\n"
        "Catches breakouts from quiet periods; the move can go either way."
    ),
    "keltner-breakout": (
        "Idea: the Keltner Channel is EMA 20 +/- 2 x ATR; a close above it is a strong move.\n"
        "Buy: the close crosses above the upper band.\n"
        "Sell: the close falls below the middle line, or the 3 x ATR trail (after +5%).\n"
        "Fewer false breakouts than Bollinger in noisy stocks."
    ),
    "keltner-reversion": (
        "Idea: closes below the lower Keltner band are stretched and tend to revert.\n"
        "Buy: the close comes back above the lower band.\n"
        "Sell: the close reaches the middle line, or the 5% stop-loss.\n"
        "Range trading; risky in strong downtrends."
    ),
    "turtle-20-10": (
        "Idea: the famous Turtle traders (Richard Dennis, 1983) bought new highs and cut losses "
        "fast.\n"
        "Buy: the close breaks the highest high of the previous 20 candles.\n"
        "Sell: the close breaks the lowest low of the previous 10 candles, or a 2 x ATR(20) stop.\n"
        "Big wins in long trends; many small losses in between (low win rate is normal)."
    ),
    "turtle-55-20": (
        "Idea: the slower Turtle system for bigger trends.\n"
        "Buy: the close breaks the 55-candle high.\n"
        "Sell: the close breaks the 20-candle low, or a 2 x ATR(20) stop.\n"
        "Fewer trades than system 1; holds trends longer."
    ),
    "high-52-week": (
        "Idea: stocks making new 52-week highs often keep going (momentum).\n"
        "Buy: the close is above the highest high of the previous 252 days.\n"
        "Sell: the close falls below SMA 50, or the 3 x ATR trail (after +5%).\n"
        "Classic momentum; buys at high prices by design."
    ),
    "volume-breakout": (
        "Idea: a breakout with heavy volume is more likely to be real.\n"
        "Buy: the close breaks the 20-candle high and volume is at least 1.5 x its 20-candle "
        "average.\n"
        "Sell: the close falls below EMA 20, or the 2 x ATR stop / 3 x ATR trail (after +5%).\n"
        "Filters weak breakouts; still fails when the move reverses next day."
    ),
    "mfi-20-80": (
        "Idea: the Money Flow Index is RSI weighted by volume.\n"
        "Buy: MFI 14 rises above 20.\nSell: MFI reaches 80, or the 6% stop-loss.\n"
        "Mean-reversion with a volume check; weak in persistent downtrends."
    ),
    "obv-trend": (
        "Idea: On Balance Volume adds volume on up days and subtracts it on down days; rising OBV "
        "shows accumulation.\n"
        "Buy: OBV crosses above its 20 EMA while the close is above SMA 50.\n"
        "Sell: OBV crosses below its 20 EMA.\n"
        "Volume often leads price; noisy on low-volume stocks."
    ),
    "cmf-zero-cross": (
        "Idea: Chaikin Money Flow checks whether closes sit near highs (buying) or lows (selling) "
        "on heavy volume.\n"
        "Buy: CMF 20 rises above +0.05 while the close is above EMA 50.\n"
        "Sell: CMF falls below -0.05.\n"
        "Confirms accumulation; slow to react."
    ),
    "orb-15-long": (
        "Idea: the first 15 minutes (09:15-09:30) set the day's opening range; breaking its high "
        "often starts the day's trend.\n"
        "Buy: price breaks above the opening-range high before 14:00.\n"
        "Sell: price falls below the range low, the 1% stop, 2% target, 1% trailing stop, or "
        "square-off at 15:15.\n"
        "Works on trending days; false breakouts on choppy days."
    ),
    "orb-15-short": (
        "Idea: the mirror of the 15-minute ORB: breaking the opening-range low often starts a "
        "down day.\n"
        "Short: price breaks below the range low before 14:00.\n"
        "Cover: price goes above the range high, the 1% stop, 2% target, 1% trailing stop, or "
        "square-off at 15:15.\n"
        "Intraday only (MIS); risky on gap-down reversal days."
    ),
    "orb-30-long": (
        "Idea: a wider 30-minute opening range (09:15-09:45) filters more noise.\n"
        "Buy: price breaks above the 30-minute range high before 14:00.\n"
        "Sell: range low, 1% stop, 2% target, 1% trailing stop, or square-off at 15:15.\n"
        "Fewer false breaks than the 15-minute version; later entries."
    ),
    "vwap-long": (
        "Idea: VWAP is the day's average price weighted by volume; institutions use it as fair "
        "value. Above VWAP = buyers in control.\n"
        "Buy: price crosses above VWAP between 09:30 and 14:30.\n"
        "Sell: price crosses below VWAP, 1% stop, 2% target, trailing stop, or square-off.\n"
        "Good on trending days; many crosses on flat days."
    ),
    "vwap-short": (
        "Idea: below VWAP = sellers in control for the day.\n"
        "Short: price crosses below VWAP between 09:30 and 14:30.\n"
        "Cover: price crosses above VWAP, 1% stop, 2% target, trailing stop, or square-off.\n"
        "Intraday only; whipsaws when price hugs VWAP."
    ),
    "vwap-ema-trend": (
        "Idea: two intraday trend checks together: price above VWAP and above EMA 20.\n"
        "Buy: the close crosses above EMA 20 while above VWAP (09:30-14:30).\n"
        "Sell: the close falls below EMA 20, the stop, target, trailing stop or square-off.\n"
        "Fewer, cleaner intraday longs."
    ),
    "pivot-r1-breakout": (
        "Idea: floor pivots from yesterday's high, low and close give today's levels (P, R1, "
        "S1...). Breaking R1 shows strength.\n"
        "Buy: price breaks above R1 (09:30-14:30).\n"
        "Sell: price falls below the pivot P, the stop, target, trailing stop or square-off.\n"
        "Works on trend days; R1 often rejects price on range days."
    ),
    "pivot-s1-bounce": (
        "Idea: S1 is often support; a bounce back above it is a buy setup.\n"
        "Buy: price climbs back above S1 (09:30-14:30).\n"
        "Sell: price reaches the pivot P (target area), the stop, trailing stop or square-off.\n"
        "Range-day strategy; fails when S1 breaks for good."
    ),
    "supertrend-7-3-intraday-short": (
        "Idea: a faster Supertrend (ATR 7) on intraday candles for short trades.\n"
        "Short: the close flips below Supertrend.\n"
        "Cover: the close flips above Supertrend, the stop, target, trailing stop or square-off.\n"
        "Intraday only; profits on down-trending days."
    ),
    "ema-9-21-intraday-short": (
        "Idea: a fast EMA cross used for intraday shorts.\n"
        "Short: EMA 9 crosses below EMA 21 during the session.\n"
        "Cover: EMA 9 crosses back above EMA 21, the stop, target, trailing stop or square-off.\n"
        "Intraday only; many trades on choppy days."
    ),
    "candle-reversal-uptrend": (
        "Idea: a bullish reversal candle (engulfing, hammer, morning star, piercing line, three "
        "inside up) after a dip is a common entry, safer when the long-term trend is up.\n"
        "Buy: one of those candles completes while the close is above SMA 200.\n"
        "Sell: close below EMA 20, a bearish engulfing or evening star, or the 2 x ATR stop.\n"
        "Candle rules are in Patterns; see how each candle did on a stock there."
    ),
    "candle-oversold-rsi": (
        "Idea: a bullish candle when RSI says oversold often marks the end of a pullback.\n"
        "Buy: RSI 14 below 40 and a bullish engulfing, hammer, (doji) morning star or harami.\n"
        "Sell: RSI 14 rises above 65, or the 2 x ATR stop.\n"
        "Fewer trades than plain RSI; the candle asks for proof that buyers came back."
    ),
    "candle-soldiers-trend": (
        "Idea: three long green candles in a row show steady buying.\n"
        "Buy: three white soldiers complete while the close is above SMA 50.\n"
        "Sell: close below SMA 20, three black crows, or the 2.5 x ATR stop.\n"
        "Rare signal; often late after a big run, so the stop matters."
    ),
}
