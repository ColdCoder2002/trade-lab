"""Each user's own SmartAPI key, stored AES-256-GCM encrypted. Never logged or returned."""

import re

from sqlalchemy.orm import Session

from backend.core import crypto
from backend.db.models import User

_PATTERN = re.compile(r"^[A-Za-z0-9-]{6,64}$")


def valid(api_key: str) -> bool:
    return bool(_PATTERN.fullmatch(api_key))


def has_key(user: User) -> bool:
    return user.api_key_enc is not None


def get(user: User, enc_key: bytes) -> str | None:
    if user.api_key_enc is None:
        return None
    return crypto.decrypt(user.api_key_enc, enc_key)


def save(db: Session, user: User, api_key: str, enc_key: bytes) -> None:
    if not valid(api_key):
        raise ValueError("invalid api key format")
    user.api_key_enc = crypto.encrypt(api_key, enc_key)
    db.flush()
