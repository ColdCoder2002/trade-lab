"""Audit log: who did what and when."""

import hashlib
from datetime import timedelta

from fastapi import Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.db.models import AuditEvent, User, utcnow

RETENTION = timedelta(days=90)


def hash_ip(ip: str) -> str:
    return hashlib.sha256(f"audit:{ip}".encode()).hexdigest()[:32] if ip else ""


def record(
    db: Session,
    action: str,
    *,
    user_id: int | None = None,
    client_code: str = "",
    detail: str = "",
    ip: str = "",
    request: Request | None = None,
) -> None:
    """Store one event. For a known client code the event is linked to that user."""
    if user_id is None and client_code:
        user_id = db.scalar(select(User.id).where(User.client_code == client_code))
    agent = request.headers.get("user-agent", "") if request else ""
    db.add(
        AuditEvent(
            user_id=user_id,
            client_code=client_code[:32],
            action=action[:40],
            detail=detail[:200],
            ip_hash=hash_ip(ip),
            user_agent=agent[:160],
        )
    )
    db.execute(delete(AuditEvent).where(AuditEvent.created_at < utcnow() - RETENTION))
    db.commit()


def recent_for_user(db: Session, user_id: int, limit: int = 50) -> list[AuditEvent]:
    q = (
        select(AuditEvent)
        .where(AuditEvent.user_id == user_id)
        .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .limit(limit)
    )
    return list(db.scalars(q))
