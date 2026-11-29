"""The 7 confirmations of a candlestick pattern, measured at the close of its last candle.

`Confirmer.measure` returns raw values (None = no data); `passed` turns them into pass / fail
with the limits in confirm_rules, so changing a limit needs no rescan. Neutral patterns have no
direction, so only volume, delivery and candle size can pass for them.
"""

import json
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import date

from backend.analytics.indicators.core import sma
from backend.analytics.indicators.oscillators import rsi
from backend.analytics.indicators.trend import atr
from backend.analytics.patterns import confirm_rules as lim
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Hit

ORDER = ("volume", "delivery", "candle", "trend", "level", "rsi", "market")


@dataclass(frozen=True)
class Values:
    volume: float | None = None  # x its 20-day average
    delivery: float | None = None  # delivered shares x their 20-day average
    delivery_pct: float | None = None  # % of traded shares delivered
    candle: float | None = None  # range x ATR(14) of the day before
    close: float | None = None
    dma: float | None = None  # 200-day average
    level: float | None = None  # support (bullish) / resistance (bearish) price
    level_away: float | None = None  # % from the pattern's low (high) to that level
    rsi: float | None = None
    market: float | None = None  # Nifty 50 % change over 20 days

    def dumps(self) -> str:
        return json.dumps({k: v for k, v in asdict(self).items() if v is not None})

    @staticmethod
    def loads(text: str | None) -> "Values | None":
        if not text:
            return None
        raw = json.loads(text)
        return Values(**{k: raw[k] for k in Values.__dataclass_fields__ if k in raw})


def passed(v: Values, side: str) -> list[bool | None]:
    """Pass / fail / no data for each check, in ORDER."""

    def at_least(x: float | None, limit: float) -> bool | None:
        return None if x is None else x >= limit

    bull, bear = side == "bull", side == "bear"
    directed = bull or bear
    trend = level = rsi_ok = market = None
    if directed and v.close is not None and v.dma is not None:
        trend = v.close > v.dma if bull else v.close < v.dma
    if directed and v.level_away is not None:
        level = abs(v.level_away) <= lim.LEVEL_PCT
    if directed and v.rsi is not None:
        rsi_ok = v.rsi <= lim.RSI_BULL_MAX if bull else v.rsi >= lim.RSI_BEAR_MIN
    if directed and v.market is not None:
        market = v.market > 0 if bull else v.market < 0
    return [
        at_least(v.volume, lim.VOLUME_X),
        at_least(v.delivery, lim.DELIVERY_X),
        at_least(v.candle, lim.CANDLE_X),
        trend,
        level,
        rsi_ok,
        market,
    ]


def count(v: Values | None, side: str) -> int:
    return 0 if v is None else sum(1 for ok in passed(v, side) if ok)


def _r(x: float | None, nd: int = 2) -> float | None:
    return None if x is None else round(x, nd)


def _avg_before(xs: Sequence[float], i: int, n: int) -> float | None:
    if i < n:
        return None
    window = xs[i - n : i]
    avg = sum(window) / n
    return avg if avg > 0 else None


class Confirmer:
    """Indicators computed once per stock, then measured for any pattern on it.

    delivery: (day, delivered qty, delivery % in basis points), oldest first.
    market: (day, Nifty 50 close), oldest first.
    """

    def __init__(
        self,
        b: Bars,
        volume: Sequence[float],
        days: Sequence[date],
        delivery: Sequence[tuple[date, int, int]] = (),
        market: Sequence[tuple[date, float]] = (),
    ) -> None:
        self.b, self.volume, self.days = b, volume, days
        self.dma = sma(b.close, lim.TREND_N)
        self.rsi = rsi(b.close, lim.RSI_N)
        self.atr = atr(b.high, b.low, b.close, lim.CANDLE_N)
        self.dlv = list(delivery)
        self.dlv_at = {d: k for k, (d, _, _) in enumerate(self.dlv)}
        self.mkt = list(market)
        self.mkt_at = {d: k for k, (d, _) in enumerate(self.mkt)}

    def measure(self, h: Hit) -> Values:
        b, i = self.b, h.end
        vol_avg = _avg_before(self.volume, i, lim.VOLUME_N)
        volume = self.volume[i] / vol_avg if vol_avg and self.volume[i] > 0 else None
        prev_atr = self.atr[i - 1] if i >= 1 else None
        candle = b.rng(i) / prev_atr if prev_atr else None
        level = away = None
        lo = h.start - lim.LEVEL_N
        if lo >= 0 and h.side in ("bull", "bear"):
            if h.side == "bull":
                low = min(b.low[h.start : i + 1])
                level = min(b.low[lo : h.start])
                away = (low - level) / low * 100 if low > 0 else None
            else:
                high = max(b.high[h.start : i + 1])
                level = max(b.high[lo : h.start])
                away = (level - high) / high * 100 if high > 0 else None
        day = self.days[i]
        delivery = pct = None
        k = self.dlv_at.get(day)
        if k is not None:
            pct = self.dlv[k][2] / 100
            avg = _avg_before([q for _, q, _ in self.dlv], k, lim.DELIVERY_N)
            delivery = self.dlv[k][1] / avg if avg else None
        market = None
        m = self.mkt_at.get(day)
        if m is not None and m >= lim.MARKET_N and self.mkt[m - lim.MARKET_N][1] > 0:
            market = (self.mkt[m][1] / self.mkt[m - lim.MARKET_N][1] - 1) * 100
        return Values(
            volume=_r(volume),
            delivery=_r(delivery),
            delivery_pct=_r(pct, 1),
            candle=_r(candle),
            close=_r(b.close[i]),
            dma=_r(self.dma[i]),
            level=_r(level),
            level_away=_r(away),
            rsi=_r(self.rsi[i], 1),
            market=_r(market),
        )
