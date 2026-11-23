import time
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend import sessions
from backend.models import AuthSession, User
from tests.conftest import API_KEY, Profiles, make_jwt

JWT_OWNER = make_jwt(int(time.time()) + 3600)
JWT_FRIEND = make_jwt(int(time.time()) + 3600) + "f"
JWT_STRANGER = make_jwt(int(time.time()) + 3600) + "x"


@pytest.fixture(autouse=True)
def _profiles(profiles: Profiles) -> None:
    profiles[JWT_OWNER] = ("owner1", "Owner")
    profiles[JWT_FRIEND] = ("FRIEND2", "Friend")
    profiles[JWT_STRANGER] = ("STRANGER9", "Someone")


def start_login(client: TestClient) -> str:
    res = client.get("/api/auth/login", follow_redirects=False)
    assert res.status_code == 302
    url = urlparse(res.headers["location"])
    qs = parse_qs(url.query)
    assert url.netloc == "smartapi.angelone.in"
    assert qs["api_key"] == [API_KEY]
    set_cookie = res.headers["set-cookie"].lower()
    assert "httponly" in set_cookie and "secure" in set_cookie and "samesite=lax" in set_cookie
    return qs["state"][0]


def callback(client: TestClient, jwt: str, state: str) -> str:
    res = client.get(
        "/api/auth/callback",
        params={
            "auth_token": jwt,
            "feed_token": "feed-1",
            "refresh_token": "ref-1",
            "state": state,
        },
        follow_redirects=False,
    )
    assert res.status_code == 302
    return str(res.headers["location"])


def login(client: TestClient, jwt: str) -> str:
    return callback(client, jwt, start_login(client))


def test_full_login_me_logout(client: TestClient) -> None:
    assert login(client, JWT_OWNER) == "/"
    me = client.get("/api/auth/me")
    assert me.json() == {"client_code": "OWNER1", "name": "Owner"}
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_me_requires_login(client: TestClient) -> None:
    res = client.get("/api/auth/me")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "not_logged_in"


def test_state_mismatch_rejected(client: TestClient) -> None:
    start_login(client)
    assert callback(client, JWT_OWNER, "forged") == "/?auth_error=state"
    assert client.get("/api/auth/me").status_code == 401


def test_missing_state_cookie_rejected(client: TestClient) -> None:
    assert callback(client, JWT_OWNER, "anything") == "/?auth_error=state"


def test_not_allowlisted_rejected(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    assert login(client, JWT_STRANGER) == "/?auth_error=not_allowed"
    with session_factory() as s:
        assert s.scalars(select(User)).all() == []
        assert s.scalars(select(AuthSession)).all() == []


def test_angel_rejects_token(client: TestClient) -> None:
    assert login(client, "bad.token.x") == "/?auth_error=angel"


def test_tokens_encrypted_and_cookie_hashed(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    login(client, JWT_OWNER)
    raw = client.cookies.get("tl_session")
    assert raw
    with session_factory() as s:
        row = s.scalars(select(AuthSession)).one()
        assert row.token_hash == sessions.hash_token(raw) != raw
        for blob in (row.jwt_enc, row.refresh_enc, row.feed_enc):
            assert JWT_OWNER.encode() not in blob
            assert b"feed-1" not in blob and b"ref-1" not in blob


def test_expired_session_is_rejected(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    login(client, JWT_OWNER)
    with session_factory() as s:
        row = s.scalars(select(AuthSession)).one()
        row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        s.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_users_are_isolated(client: TestClient) -> None:
    login(client, JWT_OWNER)
    owner_cookie = client.cookies.get("tl_session")
    client.cookies.clear()
    login(client, JWT_FRIEND)
    assert client.get("/api/auth/me").json()["client_code"] == "FRIEND2"
    client.cookies.clear()
    client.cookies.set("tl_session", owner_cookie or "", domain="testserver.local")
    assert client.get("/api/auth/me").json()["client_code"] == "OWNER1"


def test_login_not_configured(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANGEL_API_KEY")
    res = client.get("/api/auth/login", follow_redirects=False)
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "not_configured"


def test_jwt_expiry_parsing() -> None:
    now = datetime.now(UTC)
    soon = int((now + timedelta(hours=2)).timestamp())
    assert abs((sessions.jwt_expiry(make_jwt(soon), now) - now).total_seconds() - 7200) < 2
    far = int((now + timedelta(days=5)).timestamp())
    assert sessions.jwt_expiry(make_jwt(far), now) == now + sessions.MAX_AGE
    assert sessions.jwt_expiry("garbage", now) == now + sessions.FALLBACK_AGE
