"""F&O contracts from Angel's scrip master rows (pure, no DB)."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from itertools import pairwise
from typing import Any, Literal

Kind = Literal["FUT", "CE", "PE"]
_TYPES = {"FUTIDX", "OPTIDX"}


@dataclass(frozen=True)
class Contract:
    token: str
    exchange: str
    underlying: str
    symbol: str
    kind: Kind
    expiry: date
    strike: Decimal | None  # rupees; None for futures
    lot_size: int
    tick: Decimal  # rupees


def parse_expiry(text: str) -> date:
    return datetime.strptime(text.strip().upper(), "%d%b%Y").date()


def from_master(rows: list[dict[str, Any]], underlyings: set[str]) -> list[Contract]:
    """Index futures and options of the given underlyings. Angel gives strike and tick in
    paise; the lot size is read every day, never assumed."""
    out = []
    for r in rows:
        if r.get("exch_seg") != "NFO" or r.get("name") not in underlyings:
            continue
        itype = str(r.get("instrumenttype", ""))
        if itype not in _TYPES:
            continue
        symbol = str(r["symbol"])
        kind: Kind
        if itype == "FUTIDX":
            kind = "FUT"
        elif symbol.endswith("CE"):
            kind = "CE"
        elif symbol.endswith("PE"):
            kind = "PE"
        else:
            continue
        strike = Decimal(str(r["strike"])) / 100 if kind != "FUT" else None
        out.append(
            Contract(
                token=str(r["token"]),
                exchange="NFO",
                underlying=str(r["name"]),
                symbol=symbol,
                kind=kind,
                expiry=parse_expiry(str(r["expiry"])),
                strike=strike.quantize(Decimal("0.01")) if strike is not None else None,
                lot_size=int(Decimal(str(r["lotsize"]))),
                tick=(Decimal(str(r.get("tick_size") or 5)) / 100).quantize(Decimal("0.01")),
            )
        )
    return out


def strike_step(strikes: list[Decimal]) -> Decimal | None:
    """The most common gap between neighbouring strikes (Nifty: 50)."""
    ss = sorted(set(strikes))
    gaps = [b - a for a, b in pairwise(ss) if b > a]
    if not gaps:
        return None
    return max(set(gaps), key=gaps.count)


def expiries(contracts: list[Contract], kind: Kind | None, today: date) -> list[date]:
    return sorted(
        {c.expiry for c in contracts if c.expiry >= today and (kind is None or c.kind == kind)}
    )


def option_expiries_to_record(contracts: list[Contract], today: date) -> list[date]:
    """The nearest option expiry; on its expiry day also the next one."""
    ex = expiries([c for c in contracts if c.kind != "FUT"], None, today)
    if not ex:
        return []
    return ex[:2] if ex[0] == today else ex[:1]


def options_around(
    contracts: list[Contract], expiry: date, spot: Decimal, each_side: int
) -> list[Contract]:
    """CE + PE of the ATM strike and `each_side` listed strikes above and below it."""
    chain = [c for c in contracts if c.kind != "FUT" and c.expiry == expiry and c.strike]
    strikes = sorted({c.strike for c in chain if c.strike is not None})
    if not strikes:
        return []
    atm = min(range(len(strikes)), key=lambda i: (abs(strikes[i] - spot), strikes[i]))
    keep = set(strikes[max(0, atm - each_side) : atm + each_side + 1])
    return sorted(
        (c for c in chain if c.strike in keep), key=lambda c: (c.strike or Decimal(0), c.kind)
    )
