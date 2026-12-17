"""MTF eligibility and per-stock leverage, from the NSE VaR margin file (sent by a daily job)."""

from datetime import date
from decimal import Decimal

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from backend.db.models import Instrument, MtfMargin

# the list changes once a day; kept by the process until its day or size changes, so a paper
# poll every 3 s reads two numbers instead of ~730 rows (egress)
_MEMO: dict[tuple[date | None, int], dict[str, Decimal]] = {}


def margins(db: Session) -> dict[str, Decimal]:
    """token -> margin % for every MTF-eligible stock."""
    day, count = db.execute(select(func.max(MtfMargin.day), func.count())).one()
    key = (day, int(count))
    if key not in _MEMO:
        _MEMO.clear()
        _MEMO[key] = {m.token: m.margin for m in db.scalars(select(MtfMargin))}
    return dict(_MEMO[key])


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
    _MEMO.clear()
    db.execute(delete(MtfMargin))
    db.add_all(
        MtfMargin(token=tokens[s], margin=m, day=day) for s, m in items.items() if s in tokens
    )
    db.commit()
    return sum(1 for s in items if s in tokens)
