"""Live option chain from Angel FULL quotes (pure, no DB, no network)."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from backend.fno.data import contracts as cx
from backend.fno.data.contracts import Contract
from backend.fno.pricing import bs

CENT = Decimal("0.01")


def dec(value: object) -> Decimal:
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return Decimal(0)


def pct(now: Decimal, prev: Decimal) -> Decimal | None:
    return ((now - prev) / prev * 100).quantize(CENT) if prev else None


@dataclass(frozen=True)
class Level:
    price: Decimal
    qty: int
    orders: int


@dataclass(frozen=True)
class Quote:
    token: str
    ltp: Decimal
    prev: Decimal  # previous close
    oi: int
    volume: int
    bid: Decimal | None
    ask: Decimal | None
    buy: tuple[Level, ...]
    sell: tuple[Level, ...]


def _levels(raw: object) -> tuple[Level, ...]:
    out = []
    for x in raw if isinstance(raw, list) else []:
        p = dec(x.get("price"))
        if p > 0:
            out.append(Level(p, int(x.get("quantity") or 0), int(x.get("orders") or 0)))
    return tuple(out)


def parse_quote(raw: dict[str, Any]) -> Quote:
    depth = raw.get("depth") or {}
    buy, sell = _levels(depth.get("buy")), _levels(depth.get("sell"))
    return Quote(
        token=str(raw.get("symbolToken", "")),
        ltp=dec(raw.get("ltp")),
        prev=dec(raw.get("close")),
        oi=int(dec(raw.get("opnInterest"))),
        volume=int(dec(raw.get("tradeVolume"))),
        bid=buy[0].price if buy else None,
        ask=sell[0].price if sell else None,
        buy=buy,
        sell=sell,
    )


# ---------- expiries ----------


@dataclass(frozen=True)
class Expiry:
    day: date
    days: int  # calendar days left
    monthly: bool  # the last expiry of its month


def expiry_list(contracts: list[Contract], today: date) -> list[Expiry]:
    days = cx.expiries([c for c in contracts if c.kind != "FUT"], None, today)
    last_of_month: dict[tuple[int, int], date] = {}
    for d in days:
        last_of_month[(d.year, d.month)] = d
    monthly = set(last_of_month.values())
    return [Expiry(d, (d - today).days, d in monthly) for d in days]


def near_future(contracts: list[Contract], today: date) -> Contract | None:
    futs = [c for c in contracts if c.kind == "FUT" and c.expiry >= today]
    return min(futs, key=lambda c: c.expiry) if futs else None


# ---------- chain rows ----------


@dataclass(frozen=True)
class Side:
    token: str
    symbol: str
    ltp: Decimal
    prev: Decimal
    change_pct: Decimal | None
    oi: int
    volume: int
    bid: Decimal | None
    ask: Decimal | None
    iv: float | None  # percent
    delta: float | None
    gamma: float | None
    theta: float | None
    vega: float | None


@dataclass(frozen=True)
class Row:
    strike: Decimal
    ce: Side | None
    pe: Side | None


def side(c: Contract, q: Quote, spot: Decimal, now: datetime, rate: float) -> Side:
    """IV from the bid / ask middle (the last trade if one side is empty), Greeks from that IV."""
    strike = c.strike or Decimal(0)
    mid = (q.bid + q.ask) / 2 if q.bid and q.ask else q.ltp
    iv = g = None
    if spot > 0 and strike > 0 and mid > 0:
        t = bs.years_to(c.expiry, now)
        call = c.kind == "CE"
        iv = bs.implied_vol(float(mid), float(spot), float(strike), t, rate, call)
        if iv is not None:
            g = bs.greeks(float(spot), float(strike), t, iv, rate, call)
    return Side(
        token=c.token,
        symbol=c.symbol,
        ltp=q.ltp,
        prev=q.prev,
        change_pct=pct(q.ltp, q.prev),
        oi=q.oi,
        volume=q.volume,
        bid=q.bid,
        ask=q.ask,
        iv=round(iv * 100, 2) if iv is not None else None,
        delta=round(g.delta, 4) if g else None,
        gamma=round(g.gamma, 6) if g else None,
        theta=round(g.theta, 2) if g else None,
        vega=round(g.vega, 2) if g else None,
    )


def rows(
    options: list[Contract], quotes: dict[str, Quote], spot: Decimal, now: datetime, rate: float
) -> list[Row]:
    by_strike: dict[Decimal, dict[str, Side]] = {}
    for c in options:
        q = quotes.get(c.token)
        if c.strike is None or q is None:
            continue
        by_strike.setdefault(c.strike, {})[c.kind] = side(c, q, spot, now, rate)
    return [Row(k, v.get("CE"), v.get("PE")) for k, v in sorted(by_strike.items())]


# ---------- summary ----------


@dataclass(frozen=True)
class Summary:
    atm: Decimal | None
    pcr: Decimal | None
    max_pain: Decimal | None
    support: Decimal | None  # strike with the most put OI
    resistance: Decimal | None  # strike with the most call OI
    straddle: Decimal | None  # ATM call + put
    atm_iv: float | None


def _oi(s: Side | None) -> int:
    return s.oi if s else 0


def max_pain(rs: list[Row]) -> Decimal | None:
    """The expiry price at which option buyers together would get the least."""
    if not any(_oi(r.ce) or _oi(r.pe) for r in rs):
        return None

    def paid(x: Decimal) -> Decimal:
        zero = Decimal(0)
        return sum(
            (max(x - r.strike, zero) * _oi(r.ce) + max(r.strike - x, zero) * _oi(r.pe) for r in rs),
            zero,
        )

    return min((r.strike for r in rs), key=lambda x: (paid(x), x))


def summarize(rs: list[Row], spot: Decimal) -> Summary:
    if not rs:
        return Summary(None, None, None, None, None, None, None)
    atm = min(rs, key=lambda r: (abs(r.strike - spot), r.strike))
    calls, puts = sum(_oi(r.ce) for r in rs), sum(_oi(r.pe) for r in rs)
    top_c = max(rs, key=lambda r: _oi(r.ce))
    top_p = max(rs, key=lambda r: _oi(r.pe))
    ivs = [s.iv for s in (atm.ce, atm.pe) if s and s.iv is not None]
    return Summary(
        atm=atm.strike,
        pcr=(Decimal(puts) / Decimal(calls)).quantize(CENT) if calls else None,
        max_pain=max_pain(rs),
        support=top_p.strike if _oi(top_p.pe) else None,
        resistance=top_c.strike if _oi(top_c.ce) else None,
        straddle=atm.ce.ltp + atm.pe.ltp if atm.ce and atm.pe else None,
        atm_iv=round(sum(ivs) / len(ivs), 2) if ivs else None,
    )
