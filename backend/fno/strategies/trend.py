"""Trend strategies (Step 7a, batch 2): join a move that is already going. Plain first-guess
rules on indicators over the last two sessions + today, one trade a day, 10-60 points risk,
target 2R; the backtest decides which ones work."""

from datetime import time

from backend.analytics.indicators.core import ema
from backend.analytics.indicators.oscillators import macd
from backend.analytics.indicators.trend import dmi, supertrend
from backend.fno.backtest.strategy import Candle, Context, Signal, Strategy
from backend.fno.strategies.common import (
    BUFFER,
    crossed_down,
    crossed_up,
    dec,
    down,
    floats,
    green,
    high_of,
    low_of,
    ready,
    red,
    up,
)

TREND_CANDLES = 6
ADX_MIN = 20.0
IST_OFFSET_S = 19800
BAR15_S = 900


def ema_cross(ctx: Context) -> Signal | None:
    """EMA 9 crosses EMA 21 on the side of EMA 50."""
    if not ready(ctx):
        return None
    f = floats(ctx)
    e9, e21, e50 = ema(f.closes, 9), ema(f.closes, 21), ema(f.closes, 50)
    c, slow = ctx.last, e50[-1]
    if slow is None:
        return None
    if crossed_up(e9, e21) and f.closes[-1] > slow:
        return up(c, low_of(ctx.today[-3:]) - BUFFER, "EMA 9 crossed above EMA 21, above EMA 50")
    if crossed_down(e9, e21) and f.closes[-1] < slow:
        return down(c, high_of(ctx.today[-3:]) + BUFFER, "EMA 9 crossed below EMA 21, below EMA 50")
    return None


def ema20_pullback(ctx: Context) -> Signal | None:
    """Six closes on one side of a rising (falling) EMA 20, a dip to it, and a close back."""
    if not ready(ctx, first=time(10, 0)):
        return None
    f = floats(ctx)
    e = ema(f.closes, 20)
    window = e[-TREND_CANDLES - 1 :]
    if len(window) <= TREND_CANDLES or any(x is None for x in window):
        return None
    line = [x for x in window if x is not None]
    trend = f.closes[-TREND_CANDLES - 1 : -1]
    c, now = ctx.last, dec(line[-1])
    rising = line[-1] > line[0] and all(x > m for x, m in zip(trend, line[:-1], strict=True))
    if rising and c.low <= now + BUFFER and c.close > max(now, c.open):
        return up(c, min(c.low, now) - BUFFER, f"Pullback to a rising EMA 20 ({now})")
    falling = line[-1] < line[0] and all(x < m for x, m in zip(trend, line[:-1], strict=True))
    if falling and c.high >= now - BUFFER and c.close < min(now, c.open):
        return down(c, max(c.high, now) + BUFFER, f"Pullback to a falling EMA 20 ({now})")
    return None


def supertrend_flip(ctx: Context) -> Signal | None:
    """Supertrend (10, 3) turns; the stop is the Supertrend line."""
    if not ready(ctx):
        return None
    f = floats(ctx)
    st = supertrend(f.highs, f.lows, f.closes, 10, 3.0)
    was, now, line = st.up[-2], st.up[-1], st.line[-1]
    if was is None or now is None or line is None or was == now:
        return None
    if now:
        return up(ctx.last, dec(line), "Supertrend turned up")
    return down(ctx.last, dec(line), "Supertrend turned down")


def vwap_reclaim(ctx: Context) -> Signal | None:
    """Three closes below VWAP, then a strong close back above (or the mirror)."""
    if not ready(ctx, first=time(9, 45)) or len(ctx.today) < 4:
        return None
    vwap = ctx.level("VWAP")
    if vwap is None:
        return None
    c, three = ctx.last, ctx.today[-4:-1]
    if all(x.close < vwap for x in three) and c.close > vwap and green(c):
        return up(c, c.low - BUFFER, f"Reclaimed VWAP {vwap}")
    if all(x.close > vwap for x in three) and c.close < vwap and red(c):
        return down(c, c.high + BUFFER, f"Lost VWAP {vwap}")
    return None


def hh_breakout(ctx: Context) -> Signal | None:
    """Higher highs and higher lows, then a close above the last swing high (or the mirror)."""
    if not ready(ctx):
        return None
    hs, ls = ctx.levels.get("SWING_H", ()), ctx.levels.get("SWING_L", ())
    if len(hs) < 2 or len(ls) < 2 or len(ctx.today) < 2:
        return None
    c, prev = ctx.last, ctx.today[-2]
    if hs[-2] < hs[-1] and ls[-2] < ls[-1] and c.close > hs[-1] >= prev.close:
        return up(c, ls[-1] - BUFFER, f"Higher highs and lows, broke swing high {hs[-1]}")
    if hs[-2] > hs[-1] and ls[-2] > ls[-1] and c.close < ls[-1] <= prev.close:
        return down(c, hs[-1] + BUFFER, f"Lower highs and lows, broke swing low {ls[-1]}")
    return None


def macd_cross(ctx: Context) -> Signal | None:
    """MACD crosses its signal line on the trend's side of zero."""
    if not ready(ctx):
        return None
    f = floats(ctx)
    m = macd(f.closes)
    line = m.macd[-1]
    if line is None:
        return None
    if crossed_up(m.macd, m.signal) and line > 0:
        return up(ctx.last, low_of(ctx.today[-3:]) - BUFFER, "MACD crossed up above zero")
    if crossed_down(m.macd, m.signal) and line < 0:
        return down(ctx.last, high_of(ctx.today[-3:]) + BUFFER, "MACD crossed down below zero")
    return None


def adx_trend(ctx: Context) -> Signal | None:
    """+DI crosses -DI while ADX (14) shows a trend (20+)."""
    if not ready(ctx):
        return None
    f = floats(ctx)
    d = dmi(f.highs, f.lows, f.closes)
    adx = d.adx[-1]
    if adx is None or adx < ADX_MIN:
        return None
    if crossed_up(d.plus, d.minus):
        return up(ctx.last, low_of(ctx.today[-3:]) - BUFFER, f"+DI crossed -DI, ADX {adx:.0f}")
    if crossed_down(d.plus, d.minus):
        return down(ctx.last, high_of(ctx.today[-3:]) + BUFFER, f"-DI crossed +DI, ADX {adx:.0f}")
    return None


def heikin_ashi(cs: tuple[Candle, ...]) -> list[tuple[float, float, float, float]]:
    """Heikin-Ashi (open, high, low, close) of the candles."""
    out: list[tuple[float, float, float, float]] = []
    for c in cs:
        o, h, lo, cl = float(c.open), float(c.high), float(c.low), float(c.close)
        hc = (o + h + lo + cl) / 4
        ho = (out[-1][0] + out[-1][3]) / 2 if out else (o + cl) / 2
        out.append((ho, max(h, ho, hc), min(lo, ho, hc), hc))
    return out


def ha_trend(ctx: Context) -> Signal | None:
    """Heikin-Ashi: after a red candle, three green ones without a lower wick (or the mirror)."""
    if not ready(ctx) or len(ctx.today) < 3:
        return None
    ha = heikin_ashi(ctx.history + ctx.today)
    if len(ha) < 4:
        return None
    before, three = ha[-4], ha[-3:]
    if before[3] < before[0] and all(cl > o and lo >= min(o, cl) for o, _, lo, cl in three):
        return up(ctx.last, low_of(ctx.today[-3:]) - BUFFER, "Heikin-Ashi: 3 strong green candles")
    if before[3] > before[0] and all(cl < o and h <= max(o, cl) for o, h, _, cl in three):
        return down(ctx.last, high_of(ctx.today[-3:]) + BUFFER, "Heikin-Ashi: 3 strong red candles")
    return None


def fifteen(cs: tuple[Candle, ...]) -> list[Candle]:
    """Complete 15-minute candles (09:15, 09:30 ...) from 5-minute ones."""
    groups: dict[int, list[Candle]] = {}
    for c in cs:
        groups.setdefault((c.ts + IST_OFFSET_S) // BAR15_S, []).append(c)
    return [
        Candle(g[0].ts, g[0].open, high_of(g), low_of(g), g[-1].close)
        for _, g in sorted(groups.items())
        if len(g) == 3
    ]


def mtf_pullback(ctx: Context) -> Signal | None:
    """15-minute trend (close and a rising EMA 20 agree), a 5-minute red candle against it,
    then a 5-minute close above that candle's high (or the mirror)."""
    if not ready(ctx) or len(ctx.today) < 2:
        return None
    big = fifteen(ctx.history + ctx.today)
    line = ema([float(x.close) for x in big], 20)
    if len(line) < 3 or line[-1] is None or line[-3] is None:
        return None
    e_now, e_then, last15 = line[-1], line[-3], float(big[-1].close)
    c, prev = ctx.last, ctx.today[-2]
    if last15 > e_now > e_then and red(prev) and c.close > prev.high and green(c):
        return up(c, min(c.low, prev.low) - BUFFER, "15m uptrend, 5m pullback over")
    if last15 < e_now < e_then and green(prev) and c.close < prev.low and red(c):
        return down(c, max(c.high, prev.high) + BUFFER, "15m downtrend, 5m bounce over")
    return None


TREND: tuple[Strategy, ...] = (
    Strategy("ema_cross", "EMA 9 / 21 cross", ema_cross, "Fast EMA crosses slow, EMA 50 agrees"),
    Strategy("ema20_pullback", "EMA 20 pullback", ema20_pullback, "Dip to a trending EMA 20"),
    Strategy("supertrend_flip", "Supertrend flip", supertrend_flip, "Supertrend (10, 3) turns"),
    Strategy("vwap_reclaim", "VWAP reclaim", vwap_reclaim, "Back over VWAP after 3 closes below"),
    Strategy("hh_breakout", "Higher highs breakout", hh_breakout, "Trend structure, swing break"),
    Strategy("macd_cross", "MACD cross", macd_cross, "MACD / signal cross on the trend's side"),
    Strategy("adx_trend", "ADX trend (DI cross)", adx_trend, "DI cross while ADX is 20+"),
    Strategy("ha_trend", "Heikin-Ashi trend", ha_trend, "3 strong Heikin-Ashi candles"),
    Strategy("mtf_pullback", "15m trend + 5m pullback", mtf_pullback, "Pullback in the 15m trend"),
)
