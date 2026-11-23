"""Login with Angel credentials (client code + MPIN + TOTP) and a client-code allowlist.

MPIN and TOTP are passed straight to Angel and never stored or logged.
"""

import logging
from collections.abc import Callable
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend import audit, config, ratelimit, sessions
from backend.angel import AngelClient, AngelError, RateLimitedError, RejectedError
from backend.db import get_db
from backend.errors import ApiError
from backend.models import AuthSession, User

log = logging.getLogger("trade_lab.auth")

router = APIRouter(prefix="/api/auth")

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


class LoginIn(BaseModel):
    client_code: str = Field(pattern=r"^[A-Za-z0-9]{3,16}$")
    mpin: str = Field(pattern=r"^\d{4,6}$", repr=False)
    totp: str = Field(pattern=r"^\d{6}$", repr=False)


class Me(BaseModel):
    client_code: str
    name: str


@router.post("/login", response_model=Me)
def login(
    body: LoginIn,
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> Me:
    api_key = config_or_503(config.angel_api_key)
    allowed = config_or_503(config.allowed_client_codes)
    key = config_or_503(config.session_key)
    code = body.client_code.upper()
    ip = client_ip(request)

    if ratelimit.is_blocked(db, code, ip):
        log.warning("login_blocked", extra={"client_code": code})
        audit.record(db, "login_blocked", client_code=code, ip=ip, request=request)
        raise ApiError(
            429, "too_many_attempts", "Too many failed attempts. Try again in 15 minutes."
        )
    if code not in allowed:
        ratelimit.record_failure(db, code, ip)
        log.warning("login_not_allowed", extra={"client_code": code})
        audit.record(db, "login_not_allowed", client_code=code, ip=ip, request=request)
        raise ApiError(403, "not_allowed", "This Angel account is not allowed to use Trade-Lab.")

    client = angel(api_key, "")
    try:
        tokens = client.login(code, body.mpin, body.totp)
    except RateLimitedError as exc:
        raise ApiError(
            429, "angel_busy", "Angel is busy (too many requests). Try again in a minute."
        ) from exc
    except RejectedError as exc:
        ratelimit.record_failure(db, code, ip)
        log.warning("login_rejected", extra={"client_code": code, "angel_code": str(exc)})
        audit.record(db, "login_failed", client_code=code, detail=str(exc), ip=ip, request=request)
        raise ApiError(401, "invalid_credentials", "Wrong client code, MPIN or TOTP.") from exc
    except AngelError as exc:
        log.error("angel_unavailable", extra={"error": str(exc)})
        raise ApiError(502, "angel_unavailable", "Angel is not responding. Try again.") from exc

    try:
        name = client.profile().name
    except AngelError:
        name = ""

    user = sessions.upsert_user(db, code, name)
    ratelimit.clear_client(db, code)
    raw, expires = sessions.create(db, user, tokens, key)
    log.info("login_ok", extra={"user_id": user.id})
    audit.record(db, "login_ok", user_id=user.id, client_code=code, ip=ip, request=request)
    response.set_cookie(
        SESSION_COOKIE, raw, expires=expires, httponly=True, secure=True, samesite="lax", path="/"
    )
    return Me(client_code=user.client_code, name=user.name)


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


@router.get("/me", response_model=Me)
def me(user: Annotated[User, Depends(require_user)]) -> Me:
    return Me(client_code=user.client_code, name=user.name)


class ActivityOut(BaseModel):
    action: str
    detail: str
    device: str
    created_at: datetime


@router.get("/activity", response_model=list[ActivityOut])
def activity(
    user: Annotated[User, Depends(require_user)], db: Annotated[Session, Depends(get_db)]
) -> list[ActivityOut]:
    """The signed-in user's own recent security events."""
    return [
        ActivityOut(action=e.action, detail=e.detail, device=e.user_agent, created_at=e.created_at)
        for e in audit.recent_for_user(db, user.id)
    ]


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> Response:
    found = sessions.current(db, token)
    if found:
        audit.record(db, "logout", user_id=found[0].id, ip=client_ip(request), request=request)
    sessions.revoke(db, token)
    res = Response(status_code=204)
    res.delete_cookie(SESSION_COOKIE, path="/")
    return res
