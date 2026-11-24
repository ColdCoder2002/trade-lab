"""Builders for paper trading tests (Mon 5 Jan 2026 is a trading day)."""

from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from backend.paper.types import Order, Px

IST = ZoneInfo("Asia/Kolkata")
DAY = date(2026, 1, 5)
D = Decimal
NO_SLIP = D(0)


def at(h: int, m: int, day: date = DAY) -> int:
    return int(datetime(day.year, day.month, day.day, h, m, tzinfo=IST).timestamp())


def bar(h: int, m: int, o: float, hi: float, lo: float, c: float, day: date = DAY) -> Px:
    ts = at(h, m, day)
    return Px(ts, ts + 60, D(str(o)), D(str(hi)), D(str(lo)), D(str(c)))


def order(**kw: object) -> Order:
    base: dict[str, object] = {
        "token": "1",
        "side": "buy",
        "product": "MIS",
        "kind": "MARKET",
        "qty": 10,
        "active_from": at(9, 15),
        "valid_day": DAY,
    }
    base.update(kw)
    for k in ("price", "trigger", "target", "stop"):
        if isinstance(base.get(k), (int, float, str)):
            base[k] = D(str(base[k]))
    return Order(**base)  # type: ignore[arg-type]
