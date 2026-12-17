"""Per-user daily caps for features that read a lot from the database (Supabase counts every
byte sent out). Kept in usage_marks as `cap:<feature>:<user>` with step = day ordinal * 10^5 +
amount used that day, so no extra table is needed and a new day starts from zero."""

from datetime import date

from sqlalchemy.orm import Session

from backend.db.models import UsageMark, utcnow

SCALE = 100_000


def used(db: Session, feature: str, user_id: int, day: date) -> int:
    mark = db.get(UsageMark, f"cap:{feature}:{user_id}")
    if mark is None or mark.step // SCALE != day.toordinal():
        return 0
    return mark.step % SCALE


def take(db: Session, feature: str, user_id: int, day: date, amount: int, limit: int) -> bool:
    """Count `amount` against today's limit; False (nothing counted) when it would pass it."""
    now = used(db, feature, user_id, day)
    if now + amount > limit:
        return False
    name = f"cap:{feature}:{user_id}"
    mark = db.get(UsageMark, name)
    step = day.toordinal() * SCALE + now + amount
    if mark is None:
        db.add(UsageMark(name=name, step=step, updated_at=utcnow()))
    else:
        mark.step, mark.updated_at = step, utcnow()
    db.commit()
    return True
