"""Each user's own brokerage plan ("my" in a backtest request)."""

from sqlalchemy.orm import Session

from backend.db.models import BrokerProfileRow, utcnow
from backend.reference.brokers import BrokerProfile

MY = "my"


class NoProfileError(Exception):
    pass


def get(db: Session, user_id: int) -> BrokerProfile | None:
    row = db.get(BrokerProfileRow, user_id)
    return None if row is None else BrokerProfile.model_validate_json(row.data)


def put(db: Session, user_id: int, profile: BrokerProfile) -> BrokerProfile:
    mine = profile.model_copy(update={"id": MY})
    row = db.get(BrokerProfileRow, user_id)
    if row is None:
        row = BrokerProfileRow(user_id=user_id)
        db.add(row)
    row.data = mine.model_dump_json()
    row.updated_at = utcnow()
    db.flush()
    return mine


def remove(db: Session, user_id: int) -> None:
    row = db.get(BrokerProfileRow, user_id)
    if row is not None:
        db.delete(row)
        db.flush()


def resolve(db: Session, user_id: int, broker: str | BrokerProfile) -> str | BrokerProfile:
    """A built-in profile id stays as is; "my" becomes the user's saved profile."""
    if broker != MY:
        return broker
    mine = get(db, user_id)
    if mine is None:
        raise NoProfileError("Set up your own broker charges first.")
    return mine
