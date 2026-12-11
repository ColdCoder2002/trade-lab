"""5-minute charts for the Nifty page: the index, a future or an option (with its OI, IV,
delta and theta per candle). Always read with the caller's own Angel session."""

import time
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy.orm import Session

from backend.db.models import FnoContract
from backend.fno import config
from backend.fno.config import Underlying
from backend.fno.data.store import oi_points
from backend.fno.pricing import bs
from backend.integrations.angel import AngelClient
from backend.services import holidays, series
from backend.services.series import Bar

FIVE = "FIVE_MINUTE"
INDEX_TTL_S = 60.0  # the index chart, every option chart and the levels of one user share these

# (user, exchange, token, first day, today) -> (fetched at, bars); per user (own session each)
_cache: dict[tuple[str, str, str, date, date], tuple[float, list[Bar]]] = {}


def clear_cache() -> None:
    _cache.clear()


class UnknownTokenError(Exception):
    pass


@dataclass(frozen=True)
class Greek:
    ts: int
    iv: float | None
    delta: float | None
    theta: float | None


@dataclass(frozen=True)
class Chart:
    token: str
    kind: str  # INDEX, FUT, CE, PE
    bars: list[Bar]
    oi: list[tuple[int, int]]
    greeks: list[Greek]


def first_day(today: date, sessions: int) -> date:
    """The first of the last `sessions` trading days up to today."""
    d = today if holidays.is_trading_day(today) else holidays.previous_trading_day(today)
    for _ in range(sessions - 1):
        d = holidays.previous_trading_day(d)
    return d


def _bars(client: AngelClient, exchange: str, token: str, a: date, b: date) -> list[Bar]:
    raw = client.candles(exchange, token, FIVE, f"{a:%Y-%m-%d} 09:00", f"{b:%Y-%m-%d} 15:30")
    return series.merge([], [series.parse_angel_row(r) for r in raw])


def per_candle_greeks(
    opt: list[Bar], index: list[Bar], strike: float, expiry: date, call: bool
) -> list[Greek]:
    spots = {b.ts: b.c / 100 for b in index}
    out = []
    for b in opt:
        spot, prem = spots.get(b.ts), b.c / 100
        iv = g = None
        if spot and prem > 0:
            t = bs.years_to(expiry, datetime.fromtimestamp(b.ts + 300, bs.IST))
            iv = bs.implied_vol(prem, spot, strike, t, config.RISK_FREE_RATE, call)
            if iv is not None:
                g = bs.greeks(spot, strike, t, iv, config.RISK_FREE_RATE, call)
        out.append(
            Greek(
                b.ts,
                round(iv * 100, 2) if iv is not None else None,
                round(g.delta, 4) if g else None,
                round(g.theta, 2) if g else None,
            )
        )
    return out


def cached_bars(
    client: AngelClient, user: str, exchange: str, token: str, a: date, today: date
) -> list[Bar]:
    """5m candles reused for a minute, so the chart and the levels cost one Angel call."""
    key = (user, exchange, token, a, today)
    now = time.monotonic()
    hit = _cache.get(key)
    if hit and now - hit[0] < INDEX_TTL_S:
        return hit[1]
    bars = _bars(client, exchange, token, a, today)
    for k in [k for k, (at, _) in _cache.items() if now - at >= INDEX_TTL_S]:
        del _cache[k]
    _cache[key] = (now, bars)
    return bars


def build(
    db: Session,
    client: AngelClient,
    u: Underlying,
    token: str,
    today: date,
    sessions: int = 3,
    user: str = "",
) -> Chart:
    a = first_day(today, sessions)
    if token == u.index_token:
        return Chart(token, "INDEX", cached_bars(client, user, "NSE", token, a, today), [], [])
    c = db.get(FnoContract, token)
    if c is None or c.underlying != u.key:
        raise UnknownTokenError
    bars = _bars(client, c.exchange, token, a, today)
    span = (f"{a:%Y-%m-%d} 09:00", f"{today:%Y-%m-%d} 15:30")
    oi = oi_points(client.open_interest(c.exchange, token, FIVE, *span))
    if c.kind == "FUT" or c.strike is None:
        return Chart(token, "FUT", bars, oi, [])
    index = cached_bars(client, user, "NSE", u.index_token, a, today)
    greeks = per_candle_greeks(bars, index, float(c.strike), c.expiry, c.kind == "CE")
    return Chart(token, c.kind, bars, oi, greeks)
