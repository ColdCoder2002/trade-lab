"""Each user logs in with their own SmartAPI key (asked once, stored encrypted)."""

import base64
import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import LoginFailure, User
from backend.services import api_keys
from tests.conftest import API_KEY, FRIEND_KEY, KEY_B64, FakeAngel

ENC = base64.b64decode(KEY_B64)
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321"}


def stored_key(factory: sessionmaker[Session], code: str) -> str | None:
    with factory() as s:
        user = s.scalar(select(User).where(User.client_code == code))
        return api_keys.get(user, ENC) if user else None


def test_owner_env_key_moves_to_db(
    client: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    assert stored_key(session_factory, "OWNER1") == API_KEY
    # later logins work from the stored key, even without the env key
    monkeypatch.delenv("ANGEL_API_KEY")
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json=OWNER).status_code == 200


def test_owner_without_any_key_is_asked(
    client: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ANGEL_API_KEY")
    res = client.post("/api/auth/login", json=OWNER)
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "api_key_required"
    assert fake_angel.calls == []


def test_friend_first_login_needs_own_key(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    res = client.post("/api/auth/login", json=FRIEND)
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "api_key_required"
    # the owner's env key is never used for the friend, and nothing counts as a failure
    assert fake_angel.calls == []
    with session_factory() as s:
        assert s.scalars(select(LoginFailure)).all() == []


def test_friend_key_saved_then_not_needed(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    assert client.post("/api/auth/login", json={**FRIEND, "api_key": FRIEND_KEY}).status_code == 200
    assert fake_angel.calls[0].headers["X-PrivateKey"] == FRIEND_KEY
    assert stored_key(session_factory, "FRIEND2") == FRIEND_KEY
    with session_factory() as s:
        user = s.scalar(select(User).where(User.client_code == "FRIEND2"))
        assert user is not None and user.api_key_enc is not None
        assert FRIEND_KEY.encode() not in user.api_key_enc
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json=FRIEND).status_code == 200
    assert fake_angel.calls[-2].headers["X-PrivateKey"] == FRIEND_KEY


def test_friend_cannot_use_owner_key(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    res = client.post("/api/auth/login", json={**FRIEND, "api_key": API_KEY})
    assert res.status_code == 401
    assert "SmartAPI key" in res.json()["error"]["message"]
    assert stored_key(session_factory, "FRIEND2") is None


def test_wrong_new_key_keeps_the_old_one(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json={**FRIEND, "api_key": FRIEND_KEY})
    client.post("/api/auth/logout")
    res = client.post("/api/auth/login", json={**FRIEND, "api_key": "wrongKey99"})
    assert res.status_code == 401
    assert stored_key(session_factory, "FRIEND2") == FRIEND_KEY


def test_change_key_at_login(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json={**FRIEND, "api_key": FRIEND_KEY})
    client.post("/api/auth/logout")
    fake_angel.keys["FRIEND2"] = "newFriendKey3"
    res = client.post("/api/auth/login", json={**FRIEND, "api_key": "newFriendKey3"})
    assert res.status_code == 200
    assert stored_key(session_factory, "FRIEND2") == "newFriendKey3"


@pytest.mark.parametrize("bad", ["abc", "has space1", "key;drop1"])
def test_bad_key_format_is_422(client: TestClient, fake_angel: FakeAngel, bad: str) -> None:
    res = client.post("/api/auth/login", json={**FRIEND, "api_key": bad})
    assert res.status_code == 422
    assert fake_angel.calls == []


def test_key_never_in_logs_or_response(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    res = client.post("/api/auth/login", json={**FRIEND, "api_key": FRIEND_KEY})
    client.post("/api/auth/login", json={**FRIEND, "api_key": "wrongKey99"})
    assert FRIEND_KEY not in res.text
    assert FRIEND_KEY not in caplog.text and "wrongKey99" not in caplog.text
    assert client.get("/api/auth/me").json() == {"client_code": "FRIEND2", "name": "Friend"}
