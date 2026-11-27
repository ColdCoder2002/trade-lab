"""MTF eligibility and per-stock leverage, from the NSE VaR margin file (sent by a daily job)."""

from datetime import date
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.db.models import Instrument, MtfMargin


def margins(db: Session) -> dict[str, Decimal]:
    """token -> margin % for every MTF-eligible stock."""
    return {m.token: m.margin for m in db.scalars(select(MtfMargin))}


def leverage(margin: Decimal | None, cap: Decimal) -> Decimal | None:
    """100 / margin %, capped; None when the stock is not MTF-eligible."""
    return min(cap, Decimal(100) / margin) if margin else None


def replace(db: Session, day: date, items: dict[str, Decimal]) -> int:
    """Replace the list with today's file (symbol -> margin %); unknown symbols are skipped."""
    tokens = dict(
        db.execute(
            select(Instrument.symbol, Instrument.token).where(
                Instrument.kind == "EQ", Instrument.symbol.in_(items)
            )
        )
        .tuples()
        .all()
    )
    db.execute(delete(MtfMargin))
    db.add_all(
        MtfMargin(token=tokens[s], margin=m, day=day) for s, m in items.items() if s in tokens
    )
    db.commit()
    return sum(1 for s in items if s in tokens)
