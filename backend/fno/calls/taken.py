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
    w = (
        select(FnoWatchSend.order_id, FnoPaperOrder.source, FnoWatchSignal.strategies)
        .join(FnoWatchSignal, FnoWatchSignal.id == FnoWatchSend.signal_id)
        .join(FnoPaperOrder, FnoPaperOrder.id == FnoWatchSend.order_id)
        .where(FnoWatchSend.user_id == user_id, FnoWatchSend.order_id.in_(ids))
    )
    for oid, source, raw in db.execute(w):
        keys = [x["k"] for x in json.loads(raw)]
        if oid is None or not keys:
            continue
        more = f" +{len(keys) - 1}" if len(keys) > 1 else ""
        out[oid] = Origin(strategy_name(keys[0]) + more, source == "auto")
    return out
