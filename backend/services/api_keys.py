"""Each user's own SmartAPI key, stored AES-256-GCM encrypted. Never logged or returned."""

import re

from sqlalchemy.orm import Session

from backend.core import config, crypto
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


def for_user(user: User, enc_key: bytes) -> str | None:
    """The key every Angel call of this user must use. Only the owner falls back to the old
    env key (until their next login moves it to the DB); other users never get it."""
    stored = get(user, enc_key)
    if stored is not None:
        return stored
    if user.client_code == config.owner_client_code():
        return config.angel_api_key_or_none()
    return None


def save(db: Session, user: User, api_key: str, enc_key: bytes) -> None:
    if not valid(api_key):
        raise ValueError("invalid api key format")
    user.api_key_enc = crypto.encrypt(api_key, enc_key)
    db.flush()
