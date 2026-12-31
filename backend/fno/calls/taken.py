"""What the user's own paper trade of a call did: their buy price, quantity and exit."""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy.orm import Session

from backend.fno.paper import history, service


@dataclass(frozen=True)
class Taken:
    price: Decimal
    qty: int
    exit: Decimal | None  # average sell price, once the position is closed


def taken(db: Session, user_id: int, order_ids: Iterable[int | None]) -> dict[int, Taken]:
    """By order id. Lots of the same option bought together share the position's exit price."""
    ids = {i for i in order_ids if i is not None}
    if not ids:
        return {}
    out: dict[int, Taken] = {}
    for t in history.trips(service.fills(db, user_id)):
        for f in t.trip.fills:
            if f.order_id in ids and f.side == "buy":
                out[f.order_id] = Taken(f.price, f.qty, t.trip.avg_exit if t.trip.closed else None)
    return out
