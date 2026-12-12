"""Can an F&O order fill on one price observation, and at what price? (Buy shown; sell mirrored.)

Live quote (with depth):
- MARKET: walks the offers (best first) until the quantity is filled; whatever the five levels
  cannot cover fills at the last level.
- LIMIT: fills when the best offer is at or below the limit: offers up to the limit first, the
  rest at the limit (it would rest in the book).
- SL-M: triggers when the last price reaches the trigger, then fills like a market order.
1-minute candle (no depth): the equity rules, with slippage against us for market and stop
fills. Quotes without depth fall back to the candle rules on the last price.
"""

from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from backend.fno.paper.types import Level, Order, Px

PAISA = Decimal("0.01")
TICK = Decimal("0.05")
Edge = Literal["open", "high", "low"]  # where in the candle the fill happened


def paise(v: Decimal) -> Decimal:
    return v.quantize(PAISA, ROUND_HALF_UP)


def slip_price(price: Decimal, buying: bool, slip: Decimal) -> Decimal:
    """Against us by `slip` (at least one tick when there is any), never below one tick."""
    if slip <= 0:
        return paise(price)
    move = max(price * slip, TICK)
    return paise(price + move if buying else max(price - move, TICK))


def walk(levels: tuple[Level, ...], qty: int, limit: Decimal | None = None) -> Decimal | None:
    """Average price of `qty` taken from the levels given (best first); what they cannot cover
    fills at `limit` (a resting limit order), or at the last level when there is no limit."""
    left, cost = qty, Decimal(0)
    last: Decimal | None = None
    for lv in levels:
        take = min(left, max(lv.qty, 0))
        if take <= 0:
            continue
        cost += lv.price * take
        left -= take
        last = lv.price
        if left == 0:
            break
    rest = limit if limit is not None else last
    if rest is None:
        return None
    return paise((cost + rest * left) / qty)


def _book_fill(o: Order, px: Px) -> Decimal | None:
    buying = o.side == "buy"
    levels = px.offers if buying else px.bids
    if not levels:
        return None
    limit = o.price if o.kind == "LIMIT" else None
    if limit is not None:
        best = levels[0].price
        if (buying and best > limit) or (not buying and best < limit):
            return None
        levels = tuple(lv for lv in levels if (lv.price <= limit if buying else lv.price >= limit))
    return walk(levels, o.qty, limit)


def _limit(buying: bool, px: Px, limit: Decimal) -> tuple[Decimal, Edge] | None:
    if buying:
        if px.open <= limit:
            return px.open, "open"
        return (limit, "low") if px.low <= limit else None
    if px.open >= limit:
        return px.open, "open"
    return (limit, "high") if px.high >= limit else None


def _triggered(buying: bool, px: Px, trigger: Decimal) -> Edge | None:
    if buying:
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
    """Fill price and where it happened, or None."""
    buying = o.side == "buy"
    if o.kind == "SLM":
        edge = _triggered(buying, px, _need(o.trigger))
        if edge is None:
            return None
        if px.is_quote:
            got = _book_fill(Order(o.token, o.side, o.product, "MARKET", o.qty), px)
            if got is not None:
                return got, edge
        level = px.open if edge == "open" else _need(o.trigger)
        return slip_price(level, buying, slip), edge
    if px.is_quote and (px.offers if buying else px.bids):
        got = _book_fill(o, px)
        return (got, "open") if got is not None else None
    if o.kind == "MARKET":
        return slip_price(px.open, buying, slip), "open"
    return _limit(buying, px, _need(o.price))
