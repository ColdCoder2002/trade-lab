"""App login sessions. Only a hash of the cookie token is stored."""

import base64
import hashlib
import json
import secrets
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.core import crypto
from backend.db.models import AuthSession, User, utcnow
from backend.integrations.angel import LoginTokens

MAX_AGE = timedelta(hours=24)
FALLBACK_AGE = timedelta(hours=6)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def jwt_expiry(jwt: str, now: datetime) -> datetime:
    """Read `exp` from the Angel JWT (no signature check, only used for expiry)."""
    try:
        payload = jwt.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        exp = int(json.loads(base64.urlsafe_b64decode(payload))["exp"])
        expires = datetime.fromtimestamp(exp, now.tzinfo)
    except (IndexError, KeyError, TypeError, ValueError):
        return now + FALLBACK_AGE
    return min(expires, now + MAX_AGE)


def find_user(db: Session, client_code: str) -> User | None:
    return db.scalar(select(User).where(User.client_code == client_code))


def upsert_user(db: Session, client_code: str, name: str) -> User:
    user = find_user(db, client_code)
    if user is None:
        user = User(client_code=client_code, name=name)
        db.add(user)
    elif name:
        user.name = name
    db.flush()
    return user


def create(db: Session, user: User, tokens: LoginTokens, key: bytes) -> tuple[str, datetime]:
    now = utcnow()
    expires = jwt_expiry(tokens.jwt, now)
    raw = secrets.token_urlsafe(32)
    db.add(
        AuthSession(
            token_hash=hash_token(raw),
            user_id=user.id,
            jwt_enc=crypto.encrypt(tokens.jwt, key),
            refresh_enc=crypto.encrypt(tokens.refresh, key),
            feed_enc=crypto.encrypt(tokens.feed, key),
            expires_at=expires,
        )
    )
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    db.commit()
    return raw, expires


def current_user(db: Session, raw: str | None) -> User | None:
    found = current(db, raw)
    return found[0] if found else None


def revoke(db: Session, raw: str | None) -> None:
    if raw:
        db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(raw)))
        db.commit()


def current(db: Session, raw: str | None) -> tuple[User, AuthSession] | None:
    if not raw:
        return None
    row = db.execute(
        select(User, AuthSession)
        .join(AuthSession, AuthSession.user_id == User.id)
        .where(AuthSession.token_hash == hash_token(raw), AuthSession.expires_at > utcnow())
    ).first()
    return (row[0], row[1]) if row else None


def angel_jwt(session: AuthSession, key: bytes) -> str:
    return crypto.decrypt(session.jwt_enc, key)


def latest_for_client(db: Session, client_code: str) -> AuthSession | None:
    return db.scalar(
        select(AuthSession)
        .join(User, AuthSession.user_id == User.id)
        .where(User.client_code == client_code, AuthSession.expires_at > utcnow())
        .order_by(AuthSession.created_at.desc())
        .limit(1)
    )
