"""Shared FastAPI dependencies: database, logged-in user, Angel client and error mapping."""

import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Annotated

from fastapi import Cookie, Depends, Request
from sqlalchemy.orm import Session, object_session

from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import AuthSession, Instrument, User
from backend.db.session import get_db
from backend.integrations.angel import AngelClient, AngelError, RateLimitedError, RejectedError
from backend.services import api_keys, instruments, sessions

log = logging.getLogger("trade_lab.api")

SESSION_COOKIE = "tl_session"

AngelFactory = Callable[[str, str], AngelClient]


def get_angel_factory() -> AngelFactory:
    return AngelClient


def config_or_503[T](fn: Callable[[], T]) -> T:
    try:
        return fn()
    except config.ConfigError as exc:
        log.error("config_error", extra={"var": exc.name})
        raise ApiError(503, "not_configured", "This feature is not set up yet.") from exc


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "")


def require_session(
    db: Annotated[Session, Depends(get_db)],
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> tuple[User, AuthSession]:
    found = sessions.current(db, token)
    if found is None:
        raise ApiError(401, "not_logged_in", "Please log in with your Angel account.")
    return found


def require_user(found: Annotated[tuple[User, AuthSession], Depends(require_session)]) -> User:
    return found[0]


Found = Annotated[tuple[User, AuthSession], Depends(require_session)]
Db = Annotated[Session, Depends(get_db)]
Angel = Annotated[AngelFactory, Depends(get_angel_factory)]


def instrument(db: Session, symbol: str) -> Instrument:
    inst = instruments.by_symbol(db, symbol[:40])
    if inst is None:
        raise ApiError(404, "unknown_symbol", f"Unknown symbol: {symbol[:20]}")
    return inst


def is_owner(user: User) -> bool:
    return user.client_code == config_or_503(config.owner_client_code)


def angel_client(angel: AngelFactory, session: AuthSession) -> AngelClient:
    """An Angel client with the session owner's own SmartAPI key and session."""
    key = config_or_503(config.session_key)
    db = object_session(session)
    user = db.get(User, session.user_id) if db else None
    api_key = api_keys.for_user(user, key) if user else None
    if api_key is None:
        raise ApiError(401, "angel_session_expired", "Please log in again with your SmartAPI key.")
    return angel(api_key, sessions.angel_jwt(session, key))


KEY_REJECTED = (
    "Angel does not accept your SmartAPI key for market data. Make a new key under "
    '"Trading APIs" on smartapi.angelone.in, then log in again with that key.'
)


def key_rejected(exc: RejectedError) -> bool:
    """Angel's answer when the SmartAPI key itself is refused (logging in can still work)."""
    return str(exc).strip().lower() in {"invalid api key", "ag8004"}


@contextmanager
def angel_errors(user: User, what: str) -> Iterator[None]:
    """Map Angel failures to friendly API errors."""
    try:
        yield
    except RateLimitedError as exc:
        raise ApiError(
            429, "angel_busy", "Angel is busy (too many requests). Try again in a minute."
        ) from exc
    except RejectedError as exc:
        log.warning("angel_rejected", extra={"user_id": user.id, "angel_code": str(exc)})
        if key_rejected(exc):
            raise ApiError(403, "api_key_invalid", KEY_REJECTED) from exc
        raise ApiError(
            401, "angel_session_expired", "Angel session expired. Please log in again."
        ) from exc
    except AngelError as exc:
        log.error(f"{what}_failed", extra={"user_id": user.id, "error": str(exc)})
        raise ApiError(502, "angel_unavailable", "Angel is not responding. Try again.") from exc


# ---------- instruments ----------
