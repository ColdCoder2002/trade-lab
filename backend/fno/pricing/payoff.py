"""Payoff of a single or multi-leg option position: P&L at expiry (exact), P&L today
(Black-Scholes with each leg's IV), breakevens, max profit / loss and net Greeks."""

import itertools
from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_EVEN, Decimal

from backend.fno.pricing import bs

PAISA = Decimal("0.01")


@dataclass(frozen=True)
class Leg:
    kind: str  # CE, PE or FUT
    side: int  # +1 bought, -1 sold
    qty: int  # units (lots x lot size)
    price: Decimal  # premium (or futures price) paid / received per unit
    strike: Decimal | None = None
    expiry: date | None = None
    iv: float | None = None  # yearly, e.g. 0.13, for the value before expiry


@dataclass(frozen=True)
class NetGreeks:
    delta: float  # Nifty points of P&L per point of Nifty
    gamma: float
    theta: float  # rupees per day
    vega: float  # rupees per 1% of IV


def _q(x: Decimal) -> Decimal:
    return x.quantize(PAISA, ROUND_HALF_EVEN)


def value_at_expiry(leg: Leg, spot: Decimal) -> Decimal:
    if leg.kind == "FUT" or leg.strike is None:
        return spot
    if leg.kind == "CE":
        return max(spot - leg.strike, Decimal(0))
    return max(leg.strike - spot, Decimal(0))


def pnl_at_expiry(legs: list[Leg], spot: Decimal) -> Decimal:
    return _q(
        sum(
            (leg.side * leg.qty * (value_at_expiry(leg, spot) - leg.price) for leg in legs),
            Decimal(0),
        )
    )


def _years_left(leg: Leg, now: datetime) -> float | None:
    """Time to expiry in years; None once the option has expired or has no IV."""
    if leg.expiry is None or leg.iv is None:
        return None
    if now >= datetime.combine(leg.expiry, bs.EXPIRY_TIME, tzinfo=bs.IST):
        return None
    return bs.years_to(leg.expiry, now)


def _value_now(leg: Leg, spot: float, now: datetime, rate: float) -> float:
    if leg.kind == "FUT" or leg.strike is None:
        return spot
    t = _years_left(leg, now)
    if t is None or leg.iv is None:
        return float(value_at_expiry(leg, Decimal(str(spot))))
    return bs.price(spot, float(leg.strike), t, leg.iv, rate, leg.kind == "CE")


def pnl_today(legs: list[Leg], spot: float, now: datetime, rate: float) -> Decimal:
    """Estimated P&L if Nifty were at `spot` now, IVs unchanged."""
    total = sum(
        leg.side * leg.qty * (_value_now(leg, spot, now, rate) - float(leg.price)) for leg in legs
    )
    return _q(Decimal(str(total)))


def _slope_right(legs: list[Leg]) -> int:
    """P&L change per point of Nifty above every strike."""
    return sum(leg.side * leg.qty for leg in legs if leg.kind in ("CE", "FUT"))


def _slope_left(legs: list[Leg]) -> int:
    """P&L change per point of Nifty below every strike (as Nifty rises)."""
    return sum(
        leg.side * leg.qty * (1 if leg.kind == "FUT" else -1)
        for leg in legs
        if leg.kind in ("PE", "FUT")
    )


def _nodes(legs: list[Leg]) -> list[Decimal]:
    strikes = sorted({leg.strike for leg in legs if leg.strike is not None and leg.kind != "FUT"})
    return [Decimal(0), *[s for s in strikes if s > 0]]


def breakevens(legs: list[Leg]) -> list[Decimal]:
    """Nifty levels where the expiry P&L crosses zero (the payoff is straight between
    strikes, so each crossing is exact)."""
    if not legs:
        return []
    nodes = _nodes(legs)
    out: list[Decimal] = []
    pts = [(x, pnl_at_expiry(legs, x)) for x in nodes]
    for (x1, y1), (x2, y2) in itertools.pairwise(pts):
        if y1 == 0 and x1 > 0:
            out.append(x1)
        elif y1 * y2 < 0:
            out.append(_q(x1 + (x2 - x1) * (-y1) / (y2 - y1)))
    xn, yn = pts[-1]
    if yn == 0 and xn > 0:
        out.append(xn)
    slope = _slope_right(legs)
    if slope and yn * slope < 0:
        out.append(_q(xn - yn / slope))
    return sorted(set(out))


def extremes(legs: list[Leg]) -> tuple[Decimal | None, Decimal | None]:
    """(max profit, max loss) at expiry; None means unlimited. Loss is returned negative."""
    if not legs:
        return Decimal(0), Decimal(0)
    vals = [pnl_at_expiry(legs, x) for x in _nodes(legs)]
    right = _slope_right(legs)
    best = None if right > 0 else max(vals)
    worst = None if right < 0 else min(vals)
    return best, worst


def net_greeks(legs: list[Leg], spot: float, now: datetime, rate: float) -> NetGreeks:
    d = g = th = v = 0.0
    for leg in legs:
        k = leg.side * leg.qty
        if leg.kind == "FUT" or leg.strike is None:
            d += k
            continue
        t = _years_left(leg, now)
        if t is None or leg.iv is None:
            itm = (spot > float(leg.strike)) if leg.kind == "CE" else (spot < float(leg.strike))
            d += k * (1 if leg.kind == "CE" else -1) * (1 if itm else 0)
            continue
        gr = bs.greeks(spot, float(leg.strike), t, leg.iv, rate, leg.kind == "CE")
        d += k * gr.delta
        g += k * gr.gamma
        th += k * gr.theta
        v += k * gr.vega
    return NetGreeks(round(d, 4), round(g, 6), round(th, 2), round(v, 2))
