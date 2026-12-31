"""The user's own paper trades that came from a call or a watch signal: what each one made
after charges, and which strategy an order was bought for."""

import json
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoCall, FnoCallSend, FnoPaperOrder, FnoWatchSend, FnoWatchSignal
from backend.fno.calls.service import strategy_name
from backend.fno.paper import history, service
from backend.fno.paper.trades import RoundTrip, TradeFill

ZERO = Decimal(0)


@dataclass(frozen=True)
class Taken:
    ts: int  # when it was bought
    price: Decimal
    qty: int
    auto: bool = False  # a watch signal bought by the auto switch
    exit: Decimal | None = None  # average sell price, once the position is closed
    exit_ts: int | None = None
    closed_by: str | None = None  # TARGET, STOP, EXIT, SQUAREOFF, SETTLE
    charges: Decimal | None = None
    net: Decimal | None = None  # after charges


def _one(trip: RoundTrip, f: TradeFill, auto: bool) -> Taken:
    """One buy's part of the position: its own entry, and its share of the exit."""
    if not trip.closed:
        return Taken(f.ts, f.price, f.qty, auto)
    share = Decimal(f.qty) / trip.entry_qty
    sold = sum((x.charges.total for x in trip.fills if x.side == "sell"), ZERO)
    charges = history.paise(f.charges.total + sold * share)
    gross = history.paise(trip.exit_value * share - f.price * f.qty)
    return Taken(
        f.ts,
        f.price,
        f.qty,
        auto,
        exit=trip.avg_exit,
        exit_ts=trip.closed_ts,
        closed_by=trip.closed_by,
        charges=charges,
        net=gross - charges,
    )


def taken(db: Session, user_id: int, order_ids: Iterable[int | None]) -> dict[int, Taken]:
    """By order id. Lots of the same option bought together share the position's exit price."""
    ids = {i for i in order_ids if i is not None}
    if not ids:
        return {}
    q = select(FnoPaperOrder.id).where(
        FnoPaperOrder.user_id == user_id, FnoPaperOrder.id.in_(ids), FnoPaperOrder.source == "auto"
    )
    auto = set(db.scalars(q))
    return {
        f.order_id: _one(t.trip, f, f.order_id in auto)
        for t in history.trips(service.fills(db, user_id))
        if t.trip.direction == "long"
        for f in t.trip.fills
        if f.order_id in ids and f.side == "buy"
    }


def both(a: Taken | None, b: Taken | None, closed_by: str | None) -> Taken | None:
    """A pair's two buys as one trade: prices added up. `closed_by`: how the pair ended, when
    it was sold with it (None = the user sold it)."""
    if a is None or b is None:
        return a or b
    if a.exit is None or b.exit is None:  # still holds at least one of the two
        return Taken(a.ts, a.price + b.price, a.qty, a.auto)
    return Taken(
        a.ts,
        a.price + b.price,
        a.qty,
        a.auto,
        exit=a.exit + b.exit,
        exit_ts=max(a.exit_ts or 0, b.exit_ts or 0),
        closed_by=closed_by or b.closed_by,
        charges=(a.charges or ZERO) + (b.charges or ZERO),
        net=(a.net or ZERO) + (b.net or ZERO),
    )


@dataclass(frozen=True)
class Origin:
    strategy: str  # "VWAP reclaim", "+1" when one more agreed
    auto: bool


def origins(db: Session, user_id: int, order_ids: Iterable[int]) -> dict[int, Origin]:
    """The strategy behind each of the user's orders; the ones they placed themselves are
    left out."""
    ids = set(order_ids)
    if not ids:
        return {}
    out: dict[int, Origin] = {}
    q = (
        select(FnoCallSend.order_id, FnoCallSend.auto, FnoCall.strategy)
        .join(FnoCall, FnoCall.id == FnoCallSend.call_id)
        .where(FnoCallSend.user_id == user_id, FnoCallSend.order_id.in_(ids))
    )
    for oid, auto, key in db.execute(q):
        if oid is not None:
            out[oid] = Origin(strategy_name(key), bool(auto))
    w = (  # a pair has two orders
        select(FnoPaperOrder.id, FnoPaperOrder.source, FnoWatchSignal.strategies)
        .select_from(FnoWatchSend)
        .join(FnoWatchSignal, FnoWatchSignal.id == FnoWatchSend.signal_id)
        .join(
            FnoPaperOrder,
            FnoPaperOrder.id.in_((FnoWatchSend.order_id, FnoWatchSend.order2_id)),
        )
        .where(FnoWatchSend.user_id == user_id, FnoPaperOrder.id.in_(ids))
    )
    for oid, source, raw in db.execute(w):
        keys = [x["k"] for x in json.loads(raw)]
        if not keys:
            continue
        more = f" +{len(keys) - 1}" if len(keys) > 1 else ""
        out[oid] = Origin(strategy_name(keys[0]) + more, source == "auto")
    return out
