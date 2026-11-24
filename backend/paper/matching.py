"""Can an order fill on one price observation, and at what price? (Buy shown; sell mirrored.)

- MARKET: best ask / bid on a live tick, else the open with slippage against us.
- LIMIT: open already better than the limit -> the open; else the limit when touched.
- SL-M: open already past the trigger (gap) -> the open; else the trigger; both with slippage.
- SL: triggers like SL-M, then works as a limit order at its price.
"""

from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from backend.paper.types import Order, Px

PAISA = Decimal("0.01")
Edge = Literal["open", "high", "low"]  # where in the candle the fill happened


def paise(v: Decimal) -> Decimal:
    return v.quantize(PAISA, ROUND_HALF_UP)


def _slip(price: Decimal, buying: bool, slip: Decimal) -> Decimal:
    return paise(price * (1 + slip) if buying else price * (1 - slip))


def _market(o: Order, px: Px, slip: Decimal) -> Decimal:
    buying = o.side == "buy"
    quote = px.ask if buying else px.bid
    if quote is not None and quote > 0:
        return quote
    return _slip(px.open, buying, slip)


def _limit(o: Order, px: Px, limit: Decimal) -> tuple[Decimal, Edge] | None:
    if o.side == "buy":
        if px.open <= limit:
            return px.open, "open"
        return (limit, "low") if px.low <= limit else None
    if px.open >= limit:
        return px.open, "open"
    return (limit, "high") if px.high >= limit else None


def _triggered(o: Order, px: Px, trigger: Decimal) -> Edge | None:
    if o.side == "buy":
        if px.open >= trigger:
            return "open"
        return "high" if px.high >= trigger else None
    if px.open <= trigger:
        return "open"
    return "low" if px.low <= trigger else None


def _need(v: Decimal | None) -> Decimal:
    if v is None:
        raise ValueError("order is missing its price")
    return v


def match(o: Order, px: Px, slip: Decimal) -> tuple[Decimal, Edge] | None:
    """Fill price and where it happened, or None. An SL order may move to TRIGGERED."""
    if o.kind == "MARKET":
        return _market(o, px, slip), "open"
    if o.kind == "LIMIT" or (o.kind == "SL" and o.status == "TRIGGERED"):
        return _limit(o, px, _need(o.price))
    trigger = _need(o.trigger)
    edge = _triggered(o, px, trigger)
    if edge is None:
        return None
    buying = o.side == "buy"
    if o.kind == "SLM":
        level = px.open if edge == "open" else trigger
        return _slip(level, buying, slip), edge
    # SL: a limit order from the moment it triggers
    limit = _need(o.price)
    o.status = "TRIGGERED"
    o.changed = True
    if edge == "open":
        return _limit(o, px, limit)
    return (trigger, edge) if (trigger <= limit if buying else trigger >= limit) else None
