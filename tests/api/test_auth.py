import logging
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.core import ratelimit
from backend.db.models import AuthSession, LoginFailure, User
from backend.services import sessions
from tests.conftest import FakeAngel

OWNER = {"client_code": "owner1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
STRANGER = {"client_code": "STRANGER9", "mpin": "9999", "totp": "000000"}


def login(client: TestClient, creds: dict[str, str]) -> Response:
    res: Response = client.post("/api/auth/login", json=creds)
    return res


def test_full_login_me_logout(client: TestClient) -> None:
    res = login(client, OWNER)
    assert res.status_code == 200
    assert res.json() == {"client_code": "OWNER1", "name": "Owner"}
    cookie = res.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie
    assert client.get("/api/auth/me").json() == {"client_code": "OWNER1", "name": "Owner"}
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_me_requires_login(client: TestClient) -> None:
    res = client.get("/api/auth/me")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "not_logged_in"


def test_not_allowlisted_never_reaches_angel(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    res = login(client, STRANGER)
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "not_allowed"
    assert fake_angel.calls == []
    with session_factory() as s:
        assert s.scalars(select(User)).all() == []
        assert s.scalars(select(AuthSession)).all() == []


def test_wrong_mpin(client: TestClient) -> None:
    res = login(client, {**OWNER, "mpin": "0000"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "invalid_credentials"
    assert client.get("/api/auth/me").status_code == 401


def test_angel_down(client: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.down = True
    res = login(client, OWNER)
    assert res.status_code == 502
    assert res.json()["error"]["code"] == "angel_unavailable"


def test_angel_busy_is_not_a_failed_login(client: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.busy = True
    for _ in range(ratelimit.MAX_PER_CLIENT + 1):
        res = login(client, OWNER)
        assert res.status_code == 429
        assert res.json()["error"]["code"] == "angel_busy"
    fake_angel.busy = False
    assert login(client, OWNER).status_code == 200


@pytest.mark.parametrize(
    "bad",
    [
        {**OWNER, "mpin": "12ab"},
        {**OWNER, "totp": "12345"},
        {**OWNER, "client_code": "x;drop"},
        {"client_code": "OWNER1"},
    ],
)
def test_invalid_input_is_not_echoed(client: TestClient, bad: dict[str, str]) -> None:
    res = login(client, bad)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "invalid_input"
    for value in bad.values():
        if value != "OWNER1":
            assert value not in res.text


def test_rate_limit_per_client(client: TestClient, fake_angel: FakeAngel) -> None:
    for _ in range(ratelimit.MAX_PER_CLIENT):
        assert login(client, {**OWNER, "mpin": "0000"}).status_code == 401
    calls = len(fake_angel.calls)
    res = login(client, OWNER)
    assert res.status_code == 429
    assert res.json()["error"]["code"] == "too_many_attempts"
    assert len(fake_angel.calls) == calls
    assert login(client, FRIEND).status_code == 200


def test_rate_limit_per_ip(client: TestClient) -> None:
    for i in range(ratelimit.MAX_PER_IP):
        login(client, {**STRANGER, "client_code": f"ZZZ{i}"})
    assert login(client, OWNER).status_code == 429


def test_old_failures_expire(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    for _ in range(ratelimit.MAX_PER_CLIENT):
        login(client, {**OWNER, "mpin": "0000"})
    with session_factory() as s:
        for row in s.scalars(select(LoginFailure)):
            row.created_at = datetime.now(UTC) - ratelimit.WINDOW - timedelta(seconds=5)
        s.commit()
    assert login(client, OWNER).status_code == 200


def test_success_clears_client_failures(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    login(client, {**OWNER, "mpin": "0000"})
    assert login(client, OWNER).status_code == 200
    with session_factory() as s:
        keys = {r.key for r in s.scalars(select(LoginFailure))}
    assert ratelimit.client_key("OWNER1") not in keys


def test_secrets_never_stored_or_logged(
    client: TestClient, session_factory: sessionmaker[Session], caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    login(client, {**OWNER, "mpin": "0000"})
    login(client, OWNER)
    # timing fields (created, msecs, ...) are random numbers that can contain "0000"
    timing = {"created", "msecs", "relativeCreated", "thread", "process", "taskName"}
    logs = " ".join(
        str({k: v for k, v in r.__dict__.items() if k not in timing}) for r in caplog.records
    )
    for secret in ("1111", "0000", "123456"):
        assert secret not in logs
    raw = client.cookies.get("tl_session")
    assert raw
    with session_factory() as s:
        row = s.scalars(select(AuthSession)).one()
        assert row.token_hash == sessions.hash_token(raw) != raw
        for blob in (row.jwt_enc, row.refresh_enc, row.feed_enc):
            assert b"feed-1" not in blob and b"ref-1" not in blob and b"eyJ" not in blob
        dump = str([r.__dict__ for r in s.scalars(select(LoginFailure))])
        assert "1111" not in dump and "123456" not in dump


def test_expired_session_is_rejected(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    login(client, OWNER)
    with session_factory() as s:
        row = s.scalars(select(AuthSession)).one()
        row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        s.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_users_are_isolated(client: TestClient) -> None:
    login(client, OWNER)
    owner_cookie = client.cookies.get("tl_session")
    client.cookies.clear()
    login(client, FRIEND)
    assert client.get("/api/auth/me").json()["client_code"] == "FRIEND2"
    client.cookies.clear()
    client.cookies.set("tl_session", owner_cookie or "", domain="testserver.local")
    assert client.get("/api/auth/me").json()["client_code"] == "OWNER1"


def test_login_not_configured(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SESSION_ENC_KEY")
    res = login(client, OWNER)
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "not_configured"


def test_jwt_expiry_parsing() -> None:
    from tests.conftest import make_jwt

    now = datetime.now(UTC)
    soon = int((now + timedelta(hours=2)).timestamp())
    assert abs((sessions.jwt_expiry(make_jwt(soon), now) - now).total_seconds() - 7200) < 2
    far = int((now + timedelta(days=5)).timestamp())
    assert sessions.jwt_expiry(make_jwt(far), now) == now + sessions.MAX_AGE
    assert sessions.jwt_expiry("garbage", now) == now + sessions.FALLBACK_AGE
