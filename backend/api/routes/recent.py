"""Recently viewed instruments per user (for the ticker tape)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.api.deps import require_user
from backend.core.errors import ApiError
from backend.db.models import Instrument, RecentView, User, utcnow
from backend.db.session import get_db
from backend.services import instruments

router = APIRouter(prefix="/api")
KEEP = 15


def _symbols(db: Session, user: User) -> list[str]:
    q = (
        select(Instrument.symbol)
        .join(RecentView, RecentView.token == Instrument.token)
        .where(RecentView.user_id == user.id)
        .order_by(RecentView.viewed_at.desc())
        .limit(KEEP)
    )
    return list(db.scalars(q))


@router.get("/recent", response_model=list[str])
def recent(
    user: Annotated[User, Depends(require_user)], db: Annotated[Session, Depends(get_db)]
) -> list[str]:
    return _symbols(db, user)


class RecentIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)


@router.post("/recent", response_model=list[str])
def add_recent(
    body: RecentIn,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[str]:
    inst = instruments.by_symbol(db, body.symbol)
    if inst is None:
        raise ApiError(404, "unknown_symbol", "Unknown symbol.")
    row = db.get(RecentView, (user.id, inst.token))
    if row is None:
        db.add(RecentView(user_id=user.id, token=inst.token, viewed_at=utcnow()))
    else:
        row.viewed_at = utcnow()
    db.flush()
    keep = select(RecentView.token).where(RecentView.user_id == user.id)
    keep = keep.order_by(RecentView.viewed_at.desc()).limit(KEEP)
    db.execute(
        delete(RecentView).where(
            RecentView.user_id == user.id, RecentView.token.not_in(keep.scalar_subquery())
        )
    )
    db.commit()
    return _symbols(db, user)
