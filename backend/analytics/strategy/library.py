"""Built-in strategies (well-known rules), written in the same JSON format users can save."""

from functools import cache
from typing import Any

from backend.analytics.strategy.details import DETAILS
from backend.analytics.strategy.schema import Strategy

J = dict[str, Any]

DAILY = ["1D", "1W"]
SWING = ["1D", "1h"]
ANY_TF = ["1D", "1W", "1h", "15m"]
INTRA = ["15m", "1h"]


# ---- small builders that produce the JSON ----


def px(field: str = "close", shift: int = 0, factor: float = 1.0) -> J:
    out: J = {"kind": "price", "field": field}
    if shift:
        out["shift"] = shift
    if factor != 1.0:
        out["factor"] = factor
    return out


def num(v: float) -> J:
    return {"kind": "value", "value": v}


def ind(
    name: str,
    output: str = "",
    source: str = "close",
    shift: int = 0,
    factor: float = 1.0,
    **params: float,
) -> J:
    out: J = {"kind": "ind", "name": name, "params": params}
    if output:
        out["output"] = output
    if source != "close":
        out["source"] = source
    if shift:
        out["shift"] = shift
    if factor != 1.0:
        out["factor"] = factor
    return out


def _cmp(op: str) -> Any:
    return lambda a, b: {"op": op, "left": a, "right": b}


above, below, gte, lte = _cmp("gt"), _cmp("lt"), _cmp("gte"), _cmp("lte")
cross_up, cross_down = _cmp("crosses_above"), _cmp("crosses_below")


def candle(pattern: str, within: int = 1) -> J:
    """A candlestick pattern (see backend/analytics/patterns) on this candle or the last few."""
    out: J = {"pattern": pattern}
    if within != 1:
        out["within"] = within
    return out


def all_(*rules: J) -> J:
    return {"all": list(rules)}


def any_(*rules: J) -> J:
    return {"any": list(rules)}


def pct(v: float) -> J:
    return {"kind": "pct", "value": v}


def atr_x(v: float, period: int = 14) -> J:
    return {"kind": "atr", "value": v, "atr_period": period}


def trail_atr(v: float = 3, period: int = 14, activation: float = 5) -> J:
    # tested on Nifty 50 (5y): trailing that starts after +5% keeps far more of the winners
    return {"kind": "atr", "value": v, "atr_period": period, "activation_pct": activation}


def trail_pct(v: float, activation: float = 0) -> J:
    return {"kind": "pct", "value": v, "activation_pct": activation}


def s(
    id: str,
    name: str,
    category: str,
    timeframes: list[str],
    entry: J,
    exit: J,
    description: str,
    side: str = "long",
    stop_loss: J | None = None,
    target: J | None = None,
    trailing: J | None = None,
) -> J:
    return {
        "id": id,
        "name": name,
        "description": description,
        "category": category,
        "side": side,
        "timeframes": timeframes,
        "entry": entry,
        "exit": exit,
        "stop_loss": stop_loss,
        "target": target,
        "trailing": trailing,
    }


def _ma_cross(kind: str, fast: int, slow: int, tfs: list[str], name: str = "", desc: str = "") -> J:
    f, sl = ind(kind, period=fast), ind(kind, period=slow)
    label = kind.upper()
    return s(
        f"{kind}-{fast}-{slow}-cross",
        name or f"{label} {fast}/{slow} crossover",
        "trend",
        tfs,
        cross_up(f, sl),
        cross_down(f, sl),
        desc
        or f"Buy when {label} {fast} crosses above {label} {slow}; sell when it crosses below.",
    )


C = px()
EMA200 = ind("ema", period=200)
SMA200 = ind("sma", period=200)


def _raw() -> list[J]:
    st = ind("supertrend", period=10, mult=3)
    st7 = ind("supertrend", period=7, mult=3)
    macd_line, macd_sig = ind("macd", "macd"), ind("macd", "signal")
    rsi14 = ind("rsi", period=14)
    bb = {o: ind("bollinger", o) for o in ("upper", "mid", "lower")}
    kc = {o: ind("keltner", o) for o in ("upper", "mid", "lower")}
    dmi = {o: ind("adx", o) for o in ("adx", "plus", "minus")}
    ichi = {o: ind("ichimoku", o) for o in ("conversion", "base", "cloud_top", "cloud_bottom")}
    stoch_k, stoch_d = ind("stochastic", "k", k_smooth=3), ind("stochastic", "d", k_smooth=3)
    srsi_k, srsi_d = ind("stoch_rsi", "k"), ind("stoch_rsi", "d")
    orb = {
        m: (ind("opening_range", "high", minutes=m), ind("opening_range", "low", minutes=m))
        for m in (15, 30)
    }
    vwap = ind("vwap")
    piv = {o: ind("pivots", o) for o in ("p", "r1", "s1")}
    in_session = all_(gte(px("time"), num(930)), lte(px("time"), num(1430)))

    return [
        # ---- trend: moving averages ----
        _ma_cross(
            "sma",
            50,
            200,
            DAILY,
            "Golden cross (SMA 50/200)",
            "Buy on the golden cross (SMA 50 above SMA 200); sell on the death cross.",
        ),
        _ma_cross("ema", 20, 50, ANY_TF),
        _ma_cross("ema", 9, 21, ANY_TF),
        _ma_cross("ema", 12, 26, ANY_TF),
        _ma_cross("sma", 20, 50, SWING),
        _ma_cross("dema", 20, 50, SWING),
        _ma_cross("tema", 10, 30, SWING),
        _ma_cross("hma", 9, 21, SWING),
        s(
            "price-sma-200",
            "Price above SMA 200",
            "trend",
            DAILY,
            cross_up(C, SMA200),
            cross_down(C, SMA200),
            "Long-term trend filter: hold while the close is above the 200-day SMA.",
        ),
        s(
            "price-ema-50",
            "Price above EMA 50",
            "trend",
            SWING,
            cross_up(C, ind("ema", period=50)),
            cross_down(C, ind("ema", period=50)),
            "Medium-term trend: buy when the close crosses above EMA 50, sell on a close below it.",
        ),
        s(
            "ema-20-pullback",
            "EMA 200 trend + EMA 20 pullback",
            "trend",
            SWING,
            all_(above(C, EMA200), cross_up(C, ind("ema", period=20))),
            cross_down(C, ind("ema", period=50)),
            "In an uptrend (close above EMA 200), buy when price reclaims EMA 20 after a dip.",
            stop_loss=atr_x(2),
            trailing=trail_atr(),
        ),
        s(
            "triple-ema-9-21-55",
            "Triple EMA 9/21/55",
            "trend",
            ANY_TF,
            all_(
                cross_up(ind("ema", period=9), ind("ema", period=21)),
                above(ind("ema", period=21), ind("ema", period=55)),
            ),
            cross_down(ind("ema", period=9), ind("ema", period=21)),
            "Buy when EMA 9 crosses EMA 21 while EMA 21 is above EMA 55 (all three aligned).",
        ),
        s(
            "hma-turn",
            "Hull MA turn",
            "trend",
            SWING,
            cross_up(ind("hma", period=20), ind("hma", period=20, shift=1)),
            cross_down(ind("hma", period=20), ind("hma", period=20, shift=1)),
            "Buy when Hull MA 20 turns up; sell when it turns down.",
        ),
        s(
            "vwma-sma-20",
            "VWMA vs SMA 20",
            "volume",
            SWING,
            cross_up(ind("vwma", period=20), ind("sma", period=20)),
            cross_down(ind("vwma", period=20), ind("sma", period=20)),
            "Volume-weighted average above the plain average means buying volume leads: buy.",
        ),
        # ---- trend: MACD, Supertrend, PSAR, ADX, Aroon, Ichimoku ----
        s(
            "macd-signal-cross",
            "MACD signal cross",
            "momentum",
            ANY_TF,
            cross_up(macd_line, macd_sig),
            cross_down(macd_line, macd_sig),
            "Buy when MACD (12, 26) crosses above its 9-bar signal; sell when it crosses below.",
        ),
        s(
            "macd-zero-cross",
            "MACD zero-line cross",
            "momentum",
            SWING,
            cross_up(macd_line, num(0)),
            cross_down(macd_line, num(0)),
            "Buy when the MACD line crosses above zero (EMA 12 above EMA 26); sell below zero.",
        ),
        s(
            "macd-ema-200",
            "MACD cross + EMA 200 filter",
            "momentum",
            SWING,
            all_(cross_up(macd_line, macd_sig), below(macd_line, num(0)), above(C, EMA200)),
            cross_down(macd_line, macd_sig),
            "Buy a MACD signal cross below zero, only when price is above EMA 200.",
            stop_loss=atr_x(2),
        ),
        s(
            "macd-rsi",
            "MACD + RSI confirmation",
            "momentum",
            SWING,
            all_(cross_up(macd_line, macd_sig), above(rsi14, num(50))),
            cross_down(macd_line, macd_sig),
            "Buy a MACD signal cross only when RSI 14 confirms momentum (above 50).",
        ),
        s(
            "supertrend-10-3",
            "Supertrend (10, 3)",
            "trend",
            ANY_TF,
            cross_up(C, st),
            cross_down(C, st),
            "Buy when the close flips above Supertrend; sell when it flips below.",
        ),
        s(
            "supertrend-ema-200",
            "Supertrend + EMA 200",
            "trend",
            SWING,
            all_(cross_up(C, st), above(C, EMA200)),
            cross_down(C, st),
            "Supertrend buy signals taken only in a long-term uptrend.",
        ),
        s(
            "parabolic-sar",
            "Parabolic SAR",
            "trend",
            SWING,
            cross_up(C, ind("psar")),
            cross_down(C, ind("psar")),
            "Wilder's stop-and-reverse: buy when price crosses above the SAR dots, sell below.",
        ),
        s(
            "adx-dmi",
            "ADX + DMI crossover",
            "trend",
            SWING,
            all_(cross_up(dmi["plus"], dmi["minus"]), above(dmi["adx"], num(20))),
            cross_down(dmi["plus"], dmi["minus"]),
            "Buy when +DI crosses above -DI while ADX shows a trend (above 20).",
        ),
        s(
            "adx-ema-trend",
            "ADX strong trend + EMA 20",
            "trend",
            SWING,
            all_(
                cross_up(C, ind("ema", period=20)),
                above(dmi["adx"], num(25)),
                above(dmi["plus"], dmi["minus"]),
            ),
            cross_down(C, ind("ema", period=20)),
            "Buy a close above EMA 20 when ADX is above 25 and buyers lead (+DI above -DI).",
        ),
        s(
            "aroon-cross",
            "Aroon crossover",
            "trend",
            SWING,
            cross_up(ind("aroon", "up", period=25), ind("aroon", "down", period=25)),
            cross_down(ind("aroon", "up", period=25), ind("aroon", "down", period=25)),
            "Buy when Aroon Up (25) crosses above Aroon Down; sell on the reverse cross.",
        ),
        s(
            "ichimoku-tk-cross",
            "Ichimoku TK cross",
            "trend",
            DAILY,
            all_(cross_up(ichi["conversion"], ichi["base"]), above(C, ichi["cloud_top"])),
            cross_down(ichi["conversion"], ichi["base"]),
            "Buy when Tenkan crosses above Kijun with price above the cloud.",
        ),
        s(
            "ichimoku-cloud-breakout",
            "Ichimoku cloud breakout",
            "breakout",
            DAILY,
            cross_up(C, ichi["cloud_top"]),
            cross_down(C, ichi["cloud_bottom"]),
            "Buy when price closes above the Kumo cloud; sell when it closes below the cloud.",
        ),
        # ---- momentum oscillators ----
        s(
            "rsi-30-70",
            "RSI 30/70 reversal",
            "mean_reversion",
            ANY_TF,
            cross_up(rsi14, num(30)),
            cross_up(rsi14, num(70)),
            "Classic RSI: buy when RSI 14 rises back above 30; sell when it reaches 70.",
            stop_loss=pct(8),
        ),
        s(
            "rsi-2-connors",
            "Connors RSI 2",
            "mean_reversion",
            ["1D"],
            all_(above(C, SMA200), below(ind("rsi", period=2), num(10))),
            above(C, ind("sma", period=5)),
            "Larry Connors: above SMA 200, buy when RSI 2 is below 10; sell above SMA 5.",
        ),
        s(
            "rsi-50-momentum",
            "RSI 50 momentum",
            "momentum",
            ANY_TF,
            cross_up(rsi14, num(50)),
            cross_down(rsi14, num(50)),
            "Buy when RSI 14 crosses above 50 (momentum turns up); sell below 50.",
        ),
        s(
            "rsi-trend-pullback",
            "RSI 40 pullback in uptrend",
            "mean_reversion",
            SWING,
            all_(above(C, EMA200), cross_up(rsi14, num(40))),
            any_(cross_up(rsi14, num(75)), cross_down(C, EMA200)),
            "In an uptrend RSI tends to hold 40: buy when it turns up through 40, sell near 75.",
        ),
        s(
            "stochastic-oversold",
            "Stochastic 20/80",
            "mean_reversion",
            SWING,
            all_(cross_up(stoch_k, stoch_d), below(stoch_k, num(20))),
            all_(cross_down(stoch_k, stoch_d), above(stoch_k, num(80))),
            "Slow stochastic (14, 3, 3): buy a %K/%D cross below 20, sell a cross down above 80.",
            stop_loss=pct(6),
        ),
        s(
            "stoch-rsi",
            "Stochastic RSI",
            "mean_reversion",
            SWING,
            all_(cross_up(srsi_k, srsi_d), below(srsi_k, num(20))),
            cross_up(srsi_k, num(80)),
            "Buy a Stoch RSI %K/%D cross in the oversold zone; sell when %K reaches 80.",
            stop_loss=pct(6),
        ),
        s(
            "cci-reversal",
            "CCI -100 reversal",
            "mean_reversion",
            SWING,
            cross_up(ind("cci", source="hlc3"), num(-100)),
            cross_up(ind("cci", source="hlc3"), num(100)),
            "Buy when CCI 20 rises back above -100; sell when it reaches +100.",
            stop_loss=pct(6),
        ),
        s(
            "cci-breakout",
            "CCI +100 breakout",
            "momentum",
            SWING,
            cross_up(ind("cci", source="hlc3"), num(100)),
            cross_down(ind("cci", source="hlc3"), num(0)),
            "Lambert's trend use of CCI: buy above +100, exit when CCI falls below zero.",
        ),
        s(
            "williams-r",
            "Williams %R",
            "mean_reversion",
            SWING,
            cross_up(ind("williams_r"), num(-80)),
            cross_up(ind("williams_r"), num(-20)),
            "Buy when %R 14 leaves the oversold zone (above -80); sell at overbought (-20).",
            stop_loss=pct(6),
        ),
        s(
            "roc-zero-cross",
            "Rate of Change zero cross",
            "momentum",
            SWING,
            cross_up(ind("roc", period=12), num(0)),
            cross_down(ind("roc", period=12), num(0)),
            "Buy when 12-bar ROC turns positive; sell when it turns negative.",
        ),
        s(
            "awesome-zero-cross",
            "Awesome Oscillator zero cross",
            "momentum",
            SWING,
            cross_up(ind("awesome"), num(0)),
            cross_down(ind("awesome"), num(0)),
            "Bill Williams: buy when AO (5, 34) crosses above zero; sell below zero.",
        ),
        # ---- bands, channels, breakouts ----
        s(
            "bollinger-bounce",
            "Bollinger lower band bounce",
            "mean_reversion",
            SWING,
            cross_up(C, bb["lower"]),
            cross_up(C, bb["mid"]),
            "Buy when price closes back inside the lower band; sell at the middle band (SMA 20).",
            stop_loss=pct(5),
        ),
        s(
            "bollinger-breakout",
            "Bollinger upper band breakout",
            "breakout",
            SWING,
            cross_up(C, bb["upper"]),
            cross_down(C, bb["mid"]),
            "Buy a close above the upper band (volatility expansion); sell below the middle band.",
            trailing=trail_atr(),
        ),
        s(
            "bollinger-rsi",
            "Bollinger + RSI oversold",
            "mean_reversion",
            SWING,
            all_(below(C, bb["lower"]), below(rsi14, num(30))),
            above(C, bb["mid"]),
            "Buy below the lower band with RSI under 30; sell above the middle band.",
            stop_loss=pct(5),
        ),
        s(
            "bollinger-squeeze",
            "Bollinger squeeze breakout (TTM style)",
            "breakout",
            SWING,
            all_(
                cross_up(C, bb["upper"]),
                below(ind("bollinger", "upper", shift=1), ind("keltner", "upper", shift=1)),
            ),
            cross_down(C, bb["mid"]),
            "Bands inside the Keltner channel = squeeze; buy the first close above the upper band.",
        ),
        s(
            "keltner-breakout",
            "Keltner channel breakout",
            "breakout",
            SWING,
            cross_up(C, kc["upper"]),
            cross_down(C, kc["mid"]),
            "Buy a close above the Keltner upper band (EMA 20 + 2 ATR); sell below the middle.",
            trailing=trail_atr(),
        ),
        s(
            "keltner-reversion",
            "Keltner lower band reversion",
            "mean_reversion",
            SWING,
            cross_up(C, kc["lower"]),
            cross_up(C, kc["mid"]),
            "Buy when price closes back above the lower Keltner band; sell at the middle line.",
            stop_loss=pct(5),
        ),
        s(
            "turtle-20-10",
            "Turtle system 1 (Donchian 20/10)",
            "breakout",
            DAILY,
            cross_up(C, ind("donchian", "upper", period=20, shift=1)),
            cross_down(C, ind("donchian", "lower", period=10, shift=1)),
            "Richard Dennis' Turtles: buy a 20-bar high breakout, exit on a 10-bar low.",
            stop_loss=atr_x(2, 20),
        ),
        s(
            "turtle-55-20",
            "Turtle system 2 (Donchian 55/20)",
            "breakout",
            DAILY,
            cross_up(C, ind("donchian", "upper", period=55, shift=1)),
            cross_down(C, ind("donchian", "lower", period=20, shift=1)),
            "Slower Turtle system: buy a 55-bar high breakout, exit on a 20-bar low.",
            stop_loss=atr_x(2, 20),
        ),
        s(
            "high-52-week",
            "52-week high breakout",
            "breakout",
            ["1D"],
            cross_up(C, ind("highest", source="high", period=252, shift=1)),
            cross_down(C, ind("sma", period=50)),
            "Buy when price closes at a new 52-week high; sell on a close below SMA 50.",
            trailing=trail_atr(),
        ),
        s(
            "volume-breakout",
            "20-day high on high volume",
            "breakout",
            SWING,
            all_(
                cross_up(C, ind("highest", source="high", period=20, shift=1)),
                above(px("volume"), ind("sma", source="volume", period=20, factor=1.5)),
            ),
            cross_down(C, ind("ema", period=20)),
            "Buy a 20-bar high breakout when volume is 1.5x its 20-bar average.",
            stop_loss=atr_x(2),
            trailing=trail_atr(),
        ),
        # ---- volume ----
        s(
            "mfi-20-80",
            "Money Flow Index 20/80",
            "volume",
            SWING,
            cross_up(ind("mfi"), num(20)),
            cross_up(ind("mfi"), num(80)),
            "Volume-weighted RSI: buy when MFI 14 rises above 20, sell when it reaches 80.",
            stop_loss=pct(6),
        ),
        s(
            "obv-trend",
            "OBV trend",
            "volume",
            SWING,
            all_(cross_up(ind("obv"), ind("obv", "signal")), above(C, ind("sma", period=50))),
            cross_down(ind("obv"), ind("obv", "signal")),
            "Buy when On Balance Volume crosses above its 20 EMA in an uptrend (above SMA 50).",
        ),
        s(
            "cmf-zero-cross",
            "Chaikin Money Flow",
            "volume",
            SWING,
            all_(cross_up(ind("cmf"), num(0.05)), above(C, ind("ema", period=50))),
            cross_down(ind("cmf"), num(-0.05)),
            "Buy when CMF 20 shows accumulation (above +0.05) above EMA 50; sell below -0.05.",
        ),
        # ---- intraday (square-off at 15:15) ----
        s(
            "orb-15-long",
            "Opening range breakout 15 min (long)",
            "intraday",
            ["15m"],
            all_(cross_up(C, orb[15][0]), lte(px("time"), num(1400))),
            cross_down(C, orb[15][1]),
            "Buy when price breaks the high of the first 15 minutes; exit at the range low.",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "orb-15-short",
            "Opening range breakout 15 min (short)",
            "intraday",
            ["15m"],
            all_(cross_down(C, orb[15][1]), lte(px("time"), num(1400))),
            cross_up(C, orb[15][0]),
            "Short when price breaks the low of the first 15 minutes; cover at the range high.",
            side="short",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "orb-30-long",
            "Opening range breakout 30 min (long)",
            "intraday",
            ["15m"],
            all_(cross_up(C, orb[30][0]), lte(px("time"), num(1400))),
            cross_down(C, orb[30][1]),
            "Buy a break of the first 30 minutes' high; exit at the range low.",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "vwap-long",
            "VWAP cross (long)",
            "intraday",
            INTRA,
            all_(cross_up(C, vwap), in_session),
            cross_down(C, vwap),
            "Buy when price crosses above the day's VWAP between 09:30 and 14:30; exit below VWAP.",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "vwap-short",
            "VWAP cross (short)",
            "intraday",
            INTRA,
            all_(cross_down(C, vwap), in_session),
            cross_up(C, vwap),
            "Short when price crosses below the day's VWAP (09:30-14:30); cover above it.",
            side="short",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "vwap-ema-trend",
            "VWAP + EMA 20 trend",
            "intraday",
            ["15m"],
            all_(cross_up(C, ind("ema", period=20)), above(C, vwap), in_session),
            cross_down(C, ind("ema", period=20)),
            "Intraday trend: buy a close above EMA 20 when price is also above VWAP.",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "pivot-r1-breakout",
            "Pivot R1 breakout",
            "intraday",
            INTRA,
            all_(cross_up(C, piv["r1"]), in_session),
            cross_down(C, piv["p"]),
            "Buy when price breaks above R1 of the classic daily pivots; exit below the pivot.",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "pivot-s1-bounce",
            "Pivot S1 bounce",
            "intraday",
            INTRA,
            all_(cross_up(C, piv["s1"]), in_session),
            cross_up(C, piv["p"]),
            "Buy when price bounces back above S1; take profit at the pivot.",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "supertrend-7-3-intraday-short",
            "Supertrend (7, 3) intraday short",
            "intraday",
            INTRA,
            cross_down(C, st7),
            cross_up(C, st7),
            "Short when the close flips below Supertrend (7, 3); cover when it flips above.",
            side="short",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        s(
            "ema-9-21-intraday-short",
            "EMA 9/21 intraday short",
            "intraday",
            INTRA,
            all_(cross_down(ind("ema", period=9), ind("ema", period=21)), in_session),
            cross_up(ind("ema", period=9), ind("ema", period=21)),
            "Short when EMA 9 crosses below EMA 21 during the session; cover on the reverse cross.",
            side="short",
            stop_loss=pct(1),
            target=pct(2),
            trailing=trail_pct(1, activation=1),
        ),
        # ---- candlestick patterns (Phase 4) ----
        s(
            "candle-reversal-uptrend",
            "Bullish candle in an uptrend",
            "mean_reversion",
            DAILY,
            all_(
                above(C, SMA200),
                any_(
                    candle("bullish_engulfing"),
                    candle("hammer"),
                    candle("morning_star"),
                    candle("piercing_line"),
                    candle("three_inside_up"),
                ),
            ),
            any_(
                cross_down(C, ind("ema", period=20)),
                candle("bearish_engulfing"),
                candle("evening_star"),
            ),
            "Buy a bullish reversal candle while the stock is above its 200-day average; "
            "sell on a close below EMA 20 or a bearish reversal candle.",
            stop_loss=atr_x(2),
        ),
        s(
            "candle-oversold-rsi",
            "Bullish candle at oversold RSI",
            "mean_reversion",
            DAILY,
            all_(
                below(ind("rsi", period=14), num(40)),
                any_(
                    candle("bullish_engulfing"),
                    candle("hammer"),
                    candle("morning_star"),
                    candle("morning_doji_star"),
                    candle("bullish_harami"),
                ),
            ),
            cross_up(ind("rsi", period=14), num(65)),
            "Buy a bullish reversal candle when RSI 14 is below 40; sell when RSI reaches 65.",
            stop_loss=atr_x(2),
        ),
        s(
            "candle-soldiers-trend",
            "Strong bullish candles in a trend",
            "trend",
            DAILY,
            all_(
                above(C, ind("sma", period=50)),
                any_(
                    candle("three_white_soldiers"),
                    candle("three_outside_up"),
                    candle("rising_three_methods"),
                    candle("bullish_marubozu"),
                ),
            ),
            any_(cross_down(C, ind("sma", period=20)), candle("three_black_crows")),
            "Buy strong bullish candles (soldiers, three outside up, rising three methods, "
            "marubozu) above the 50-day average; sell below SMA 20 or on three black crows.",
            stop_loss=atr_x(2.5),
        ),
    ]


@cache
def defaults() -> tuple[Strategy, ...]:
    return tuple(
        Strategy.model_validate(raw | {"details": DETAILS.get(raw["id"], "")}) for raw in _raw()
    )


def by_id(strategy_id: str) -> Strategy | None:
    return next((x for x in defaults() if x.id == strategy_id), None)
