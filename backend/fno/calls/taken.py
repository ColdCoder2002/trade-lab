"""What the user's own paper trade of a call did: their buy price, quantity and exit."""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoPaperOrder
from backend.fno.paper import history, service


@dataclass(frozen=True)
class Taken:
    price: Decimal
    qty: int
    exit: Decimal | None  # average sell price, once the position is closed
    auto: bool = False  # a watch signal bought by the auto switch


def taken(db: Session, user_id: int, order_ids: Iterable[int | None]) -> dict[int, Taken]:
    """By order id. Lots of the same option bought together share the position's exit price."""
    ids = {i for i in order_ids if i is not None}
    if not ids:
        return {}
    q = select(FnoPaperOrder.id).where(
        FnoPaperOrder.user_id == user_id, FnoPaperOrder.id.in_(ids), FnoPaperOrder.source == "auto"
    )
    auto = set(db.scalars(q))
    out: dict[int, Taken] = {}
    for t in history.trips(service.fills(db, user_id)):
        for f in t.trip.fills:
            if f.order_id in ids and f.side == "buy":
                exit_price = t.trip.avg_exit if t.trip.closed else None
                out[f.order_id] = Taken(f.price, f.qty, exit_price, f.order_id in auto)
    return out
