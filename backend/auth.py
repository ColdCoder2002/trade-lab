"""Login with Angel One (publisher login) + client-code allowlist."""

import hmac
import logging
import secrets
from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import config, sessions
from backend.angel import AngelClient, AngelError, publisher_login_url
from backend.db import get_db
from backend.errors import ApiError
from backend.models import User

log = logging.getLogger("trade_lab.auth")

router = APIRouter(prefix="/api/auth")

STATE_COOKIE = "tl_oauth_state"
SESSION_COOKIE = "tl_session"

AngelFactory = Callable[[str, str], AngelClient]


def get_angel_factory() -> AngelFactory:
    return AngelClient


def _config_or_503[T](fn: Callable[[], T]) -> T:
    try:
        return fn()
    except config.ConfigError as exc:
        log.error("config_error", extra={"var": exc.name})
        raise ApiError(503, "not_configured", "Login is not set up yet.") from exc


def _fail(reason: str) -> RedirectResponse:
    log.warning("login_failed", extra={"reason": reason})
    res = RedirectResponse(f"/?auth_error={reason}", status_code=302)
    res.delete_cookie(STATE_COOKIE, path="/api/auth")
    return res


@router.get("/login")
def login() -> RedirectResponse:
    api_key = _config_or_503(config.angel_api_key)
    state = secrets.token_urlsafe(32)
    res = RedirectResponse(publisher_login_url(api_key, state), status_code=302)
    res.set_cookie(
        STATE_COOKIE,
        state,
        max_age=600,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/api/auth",
    )
    return res


@router.get("/callback")
def callback(
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
    auth_token: str | None = None,
    feed_token: str | None = None,
    refresh_token: str | None = None,
    state: str | None = None,
    expected_state: Annotated[str | None, Cookie(alias=STATE_COOKIE)] = None,
) -> RedirectResponse:
    if not state or not expected_state or not hmac.compare_digest(state, expected_state):
        return _fail("state")
    if not auth_token:
        return _fail("token")
    api_key = _config_or_503(config.angel_api_key)
    allowed = _config_or_503(config.allowed_client_codes)
    key = _config_or_503(config.session_key)

    try:
        profile = angel(api_key, auth_token).profile()
    except AngelError as exc:
        log.warning("angel_profile_failed", extra={"error": str(exc)})
        return _fail("angel")
    if profile.client_code not in allowed:
        return _fail("not_allowed")

    user = sessions.upsert_user(db, profile.client_code, profile.name)
    tokens = sessions.AngelTokens(auth_token, refresh_token or "", feed_token or "")
    raw, expires = sessions.create(db, user, tokens, key)
    log.info("login_ok", extra={"user_id": user.id})

    res = RedirectResponse("/", status_code=302)
    res.delete_cookie(STATE_COOKIE, path="/api/auth")
    res.set_cookie(
        SESSION_COOKIE, raw, expires=expires, httponly=True, secure=True, samesite="lax", path="/"
    )
    return res


def require_user(
    db: Annotated[Session, Depends(get_db)],
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> User:
    user = sessions.current_user(db, token)
    if user is None:
        raise ApiError(401, "not_logged_in", "Please log in with Angel One.")
    return user


class Me(BaseModel):
    client_code: str
    name: str


@router.get("/me", response_model=Me)
def me(user: Annotated[User, Depends(require_user)]) -> Me:
    return Me(client_code=user.client_code, name=user.name)


@router.post("/logout", status_code=204)
def logout(
    db: Annotated[Session, Depends(get_db)],
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> Response:
    sessions.revoke(db, token)
    res = Response(status_code=204)
    res.delete_cookie(SESSION_COOKIE, path="/")
    return res
