"""Stored series for simulator tests: Fri 2 Jan and Mon 5 Jan 2026 (Nifty 1m + 5m, India VIX)."""

import math
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from backend.db.models import FnoContract, FnoSeries
from backend.fno import config
from backend.services import series
from backend.services.series import Bar

IST = ZoneInfo("Asia/Kolkata")
PREV = date(2026, 1, 2)
DAY = date(2026, 1, 5)
EXPIRY = date(2026, 1, 6)  # Tuesday
NIFTY = config.UNDERLYINGS[0].index_token


def at(d: date, h: int, m: int, s: int = 0) -> int:
    return int(datetime(d.year, d.month, d.day, h, m, s, tzinfo=IST).timestamp())


def level(i: int, base: float) -> float:
    return base + 60 * math.sin(i / 40) + 0.1 * i


def minutes(d: date, base: float) -> list[Bar]:
    out: list[Bar] = []
    prev = level(0, base)
    for i in range(375):
        c = level(i + 1, base)
        o = prev
        ts = at(d, 9, 15) + 60 * i
        hi, lo = max(o, c) + 3, min(o, c) - 3
        out.append(Bar(ts, round(o * 100), round(hi * 100), round(lo * 100), round(c * 100), 0))
        prev = c
    return out


def five(bars: list[Bar]) -> list[Bar]:
    return series.intraday(bars, 5)


def vix(d: date, value: float) -> list[Bar]:
    p = round(value * 100)
    return [Bar(at(d, 9, 15) + 300 * i, p, p + 10, p - 10, p, 0) for i in range(75)]


def _put(db: Session, token: str, interval: str, exchange: str, bars: list[Bar]) -> None:
    db.merge(
        FnoSeries(
            token=token,
            interval=interval,
            exchange=exchange,
            data=series.encode(bars),
            oi=None,
            count=len(bars),
            first_ts=bars[0].ts if bars else None,
            last_ts=bars[-1].ts if bars else None,
            filled_to=DAY,
        )
    )


def seed(db: Session) -> None:
    """Two sessions of Nifty and India VIX, plus today's contracts (lot 65, 50-point strikes)."""
    one = minutes(PREV, 25950) + minutes(DAY, 26000)
    _put(db, NIFTY, "1m", "NSE", one)
    _put(db, NIFTY, "5m", "NSE", five(one))
    vx = vix(PREV, 10.0) + vix(DAY, 12.0)
    _put(db, config.VIX_TOKEN, "5m", "NSE", vx)
    daily = [Bar(at(d, 0, 0), 1000, 1000, 1000, 1000, 0) for d in (PREV, DAY)]
    _put(db, config.VIX_TOKEN, "1d", "NSE", daily)
    later = date.today() + timedelta(days=30)
    for i, strike in enumerate((26000, 26050)):
        db.merge(
            FnoContract(
                token=f"9{i}",
                exchange="NFO",
                underlying="NIFTY",
                symbol=f"NIFTY{strike}CE",
                kind="CE",
                expiry=later,
                strike=strike,
                lot_size=65,
                tick=5,
            )
        )
    db.commit()
