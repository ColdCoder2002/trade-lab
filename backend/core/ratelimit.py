"""Failed-login limits, stored in the DB (serverless has no shared memory)."""

import hashlib
from datetime import timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from backend.db.models import LoginFailure, utcnow

WINDOW = timedelta(minutes=15)
MAX_PER_CLIENT = 5
MAX_PER_IP = 20


def client_key(client_code: str) -> str:
    return f"client:{client_code}"


def ip_key(ip: str) -> str:
    return "ip:" + hashlib.sha256(ip.encode()).hexdigest()[:32]


def _count(db: Session, key: str) -> int:
    since = utcnow() - WINDOW
    q = select(func.count()).where(LoginFailure.key == key, LoginFailure.created_at > since)
    return int(db.scalar(q) or 0)


def is_blocked(db: Session, client_code: str, ip: str) -> bool:
    return (
        _count(db, client_key(client_code)) >= MAX_PER_CLIENT
        or _count(db, ip_key(ip)) >= MAX_PER_IP
    )


def record_failure(db: Session, client_code: str, ip: str) -> None:
    db.add_all([LoginFailure(key=client_key(client_code)), LoginFailure(key=ip_key(ip))])
    db.execute(delete(LoginFailure).where(LoginFailure.created_at < utcnow() - timedelta(days=1)))
    db.commit()


def clear_client(db: Session, client_code: str) -> None:
    db.execute(delete(LoginFailure).where(LoginFailure.key == client_key(client_code)))
