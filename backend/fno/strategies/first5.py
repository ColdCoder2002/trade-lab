"""The first five price-action strategies (owner 2026-12-12). Plain rules, first guesses: the
backtest says which ones made money. Each takes at most one trade a day, from 09:30 to 14:30,
risks 10-60 Nifty points and aims for 2R. Watch only (owner 2026-12-14): never live alerts.
"""

from datetime import datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

from backend.fno.backtest.strategy import Candle, Context, Signal, Strategy

IST = ZoneInfo("Asia/Kolkata")
MIN_RISK = Decimal(10)  # Nifty points
MAX_RISK = Decimal(60)
TARGET_R = 2
BUFFER = Decimal(5)  # points beyond a level or a candle's low / high
FIRST = time(9, 30)
LAST = time(14, 30)
OR_CANDLES = 3  # 09:15-09:30
ORB_LAST = time(11, 0)
TREND_CANDLES = 6  # VWAP pullback: closes on one side before the pullback
SWEEP_MIN = Decimal(3)  # liquidity sweep: at least this far through the level
WICK_X_BODY = 2  # rejection wick: at least 2x the body
WICK_OF_RANGE = Decimal("0.5")  # ... and half the candle
MIN_RANGE = Decimal(8)


def _clock(ctx: Context) -> time:
    return datetime.fromtimestamp(ctx.now, IST).time()


def _ready(ctx: Context, first: time = FIRST, last: time = LAST) -> bool:
    return ctx.trades_today == 0 and bool(ctx.today) and first <= _clock(ctx) <= last


def _up(c: Candle, stop: Decimal, why: str) -> Signal | None:
    risk = c.close - stop
    if not MIN_RISK <= risk <= MAX_RISK:
        return None
    return Signal("CE", stop, c.close + risk * TARGET_R, why)


def _down(c: Candle, stop: Decimal, why: str) -> Signal | None:
    risk = stop - c.close
    if not MIN_RISK <= risk <= MAX_RISK:
        return None
    return Signal("PE", stop, c.close - risk * TARGET_R, why)


def _all(ctx: Context, *kinds: str) -> list[tuple[str, Decimal]]:
    return [(k, p) for k in kinds for p in ctx.levels.get(k, ())]


# ---------- 1. opening range breakout ----------


def orb(ctx: Context) -> Signal | None:
    """The first 5-minute close outside the 09:15-09:30 range; stop at the range's middle."""
    if not _ready(ctx, last=ORB_LAST):
        return None
    hi, lo = ctx.level("ORH"), ctx.level("ORL")
    after = ctx.today[OR_CANDLES:]
    if hi is None or lo is None or not after:
        return None
    c, mid = ctx.last, (hi + lo) / 2
    earlier = after[:-1]
    if c.close > hi and all(x.close <= hi for x in earlier):
        return _up(c, mid, f"Closed above the opening range high {hi}")
    if c.close < lo and all(x.close >= lo for x in earlier):
        return _down(c, mid, f"Closed below the opening range low {lo}")
    return None


# ---------- 2. previous day high / low breakout + retest ----------


def pdh_retest(ctx: Context) -> Signal | None:
    """Broke the previous day's high (or low) earlier, now came back to it and held."""
    if not _ready(ctx):
        return None
    c, before = ctx.last, ctx.today[:-1]
    pdh, pdl = ctx.level("PDH"), ctx.level("PDL")
    broke_up = pdh is not None and any(x.close > pdh for x in before)
    if broke_up and pdh is not None and c.low <= pdh + BUFFER and c.close > max(pdh, c.open):
        return _up(c, min(c.low, pdh) - BUFFER, f"Retest of previous day high {pdh} held")
    broke_down = pdl is not None and any(x.close < pdl for x in before)
    if broke_down and pdl is not None and c.high >= pdl - BUFFER and c.close < min(pdl, c.open):
        return _down(c, max(c.high, pdl) + BUFFER, f"Retest of previous day low {pdl} held")
    return None


# ---------- 3. rejection wick at a level ----------

LEVEL_KINDS = ("PDH", "PDL", "PDC", "ORH", "ORL", "P", "TC", "BC", "R1", "R2", "S1", "S2")
SWING_KINDS = ("SWING_H", "SWING_L", "ROUND", "VWAP")


def rejection(ctx: Context) -> Signal | None:
    """A long lower wick off a level below (buy) or a long upper wick off a level above (sell)."""
    if not _ready(ctx):
        return None
    c = ctx.last
    rng, body = c.high - c.low, abs(c.close - c.open)
    if rng < MIN_RANGE:
        return None
    low_wick = min(c.open, c.close) - c.low
    high_wick = c.high - max(c.open, c.close)
    levels = _all(ctx, *LEVEL_KINDS, *SWING_KINDS)
    if low_wick >= WICK_X_BODY * body and low_wick >= rng * WICK_OF_RANGE:
        hit = [(k, p) for k, p in levels if c.low <= p + 2 and c.close > p]
        if hit:
            k, p = max(hit, key=lambda x: x[1])
            return _up(c, c.low - BUFFER, f"Rejected from {k} {p} (long lower wick)")
    if high_wick >= WICK_X_BODY * body and high_wick >= rng * WICK_OF_RANGE:
        hit = [(k, p) for k, p in levels if c.high >= p - 2 and c.close < p]
        if hit:
            k, p = min(hit, key=lambda x: x[1])
            return _down(c, c.high + BUFFER, f"Rejected from {k} {p} (long upper wick)")
    return None


# ---------- 4. liquidity sweep (fake breakout) ----------


def sweep(ctx: Context) -> Signal | None:
    """Price ran through a key low (high) to grab stops and closed back inside: trade back."""
    if not _ready(ctx):
        return None
    c = ctx.last
    lows = [(k, p) for k, p in _all(ctx, "PDL", "ORL", "SWING_L") if c.low < p - SWEEP_MIN]
    lows = [(k, p) for k, p in lows if c.close > p]
    if lows:
        k, p = max(lows, key=lambda x: x[1])
        return _up(c, c.low - BUFFER, f"Swept {k} {p} and closed back above")
    highs = [(k, p) for k, p in _all(ctx, "PDH", "ORH", "SWING_H") if c.high > p + SWEEP_MIN]
    highs = [(k, p) for k, p in highs if c.close < p]
    if highs:
        k, p = min(highs, key=lambda x: x[1])
        return _down(c, c.high + BUFFER, f"Swept {k} {p} and closed back below")
    return None


# ---------- 5. VWAP trend pullback ----------


def vwap_pullback(ctx: Context) -> Signal | None:
    """Six closes on one side of VWAP, then a dip to VWAP that closes back with the trend."""
    if not _ready(ctx, first=time(10, 0)):
        return None
    vwap = ctx.level("VWAP")
    trend = ctx.today[-TREND_CANDLES - 1 : -1]
    if vwap is None or len(trend) < TREND_CANDLES:
        return None
    c = ctx.last
    above = all(x.close > vwap for x in trend)
    if above and c.low <= vwap + BUFFER and c.close > max(vwap, c.open):
        return _up(c, min(c.low, vwap) - BUFFER, f"Pullback to VWAP {vwap} in an uptrend")
    below = all(x.close < vwap for x in trend)
    if below and c.high >= vwap - BUFFER and c.close < min(vwap, c.open):
        return _down(c, max(c.high, vwap) + BUFFER, f"Pullback to VWAP {vwap} in a downtrend")
    return None


FIRST5: tuple[Strategy, ...] = (
    Strategy("orb", "Opening range breakout", orb, "Trade the first close outside 09:15-09:30"),
    Strategy(
        "pdh_retest",
        "PDH / PDL breakout + retest",
        pdh_retest,
        "Break the previous day's high / low, then buy the retest that holds",
    ),
    Strategy(
        "rejection",
        "Rejection wick at a level",
        rejection,
        "A long wick off a support / resistance level",
    ),
    Strategy(
        "sweep",
        "Liquidity sweep (fake breakout)",
        sweep,
        "Price pokes through a key high / low and snaps back",
    ),
    Strategy(
        "vwap_pullback",
        "VWAP trend pullback",
        vwap_pullback,
        "In a trend, buy the dip to VWAP",
    ),
)
