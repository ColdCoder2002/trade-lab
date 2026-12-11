"""Builders for F&O paper tests (Mon 5 Jan 2026 is a trading day; the option expires Tue 6)."""

from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from backend.fno.paper.types import Contract, ContractBook, Level, Order, Px

IST = ZoneInfo("Asia/Kolkata")
DAY = date(2026, 1, 5)
EXPIRY = date(2026, 1, 6)
D = Decimal
NO_SLIP = D(0)
CE = Contract("1010", "NIFTY06JAN2626000CE", "CE", D(26000), EXPIRY, 65)
PE = Contract("2010", "NIFTY06JAN2626000PE", "PE", D(26000), EXPIRY, 65)


def at(h: int, m: int, day: date = DAY, s: int = 0) -> int:
    return int(datetime(day.year, day.month, day.day, h, m, s, tzinfo=IST).timestamp())


def bar(h: int, m: int, o: float, hi: float, lo: float, c: float, day: date = DAY) -> Px:
    ts = at(h, m, day)
    return Px(ts, ts + 60, D(str(o)), D(str(hi)), D(str(lo)), D(str(c)))


def levels(*pairs: tuple[float, int]) -> tuple[Level, ...]:
    return tuple(Level(D(str(p)), q) for p, q in pairs)


def quote(ts: int, ltp: float, bids: tuple[Level, ...] = (), offers: tuple[Level, ...] = ()) -> Px:
    return Px.quote(ts, D(str(ltp)), bids, offers)


def order(**kw: object) -> Order:
    base: dict[str, object] = {
        "token": CE.token,
        "side": "buy",
        "product": "MIS",
        "kind": "MARKET",
        "qty": 65,
        "active_from": at(9, 15),
        "valid_day": DAY,
    }
    base.update(kw)
    for k in ("price", "trigger", "target", "stop", "trail"):
        if isinstance(base.get(k), (int, float, str)):
            base[k] = D(str(base[k]))
    return Order(**base)  # type: ignore[arg-type]


def book(*orders: Order, contract: Contract = CE) -> ContractBook:
    return ContractBook(contract, list(orders))
