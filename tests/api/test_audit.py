from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import AuditEvent
from backend.services import audit

OWNER = {"client_code": "owner1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
STRANGER = {"client_code": "STRANGER9", "mpin": "9999", "totp": "000000"}
UA = {"user-agent": "TestPhone/1.0"}


def _events(factory: sessionmaker[Session]) -> list[AuditEvent]:
    with factory() as s:
        return list(s.scalars(select(AuditEvent).order_by(AuditEvent.id)))


def test_login_flow_is_audited(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    client.post("/api/auth/login", json={**OWNER, "mpin": "0000"}, headers=UA)
    client.post("/api/auth/login", json=OWNER, headers=UA)
    client.post("/api/auth/logout")
    events = _events(session_factory)
    assert [e.action for e in events] == ["login_failed", "api_key_saved", "login_ok", "logout"]
    assert events[0].detail == "AB1050"
    assert events[2].user_agent == "TestPhone/1.0"
    # the failure happened before the user row existed; later events are linked
    assert events[0].user_id is None
    assert events[2].user_id is not None
    assert events[1].user_id == events[2].user_id == events[3].user_id


def test_failures_on_a_known_account_are_linked(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json=OWNER)
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json={**OWNER, "mpin": "0000"})
    client.post("/api/auth/login", json=OWNER)
    actions = [a["action"] for a in client.get("/api/auth/activity").json()]
    assert actions == ["login_ok", "login_failed", "logout", "login_ok", "api_key_saved"]


def test_not_allowed_is_audited(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    client.post("/api/auth/login", json=STRANGER)
    (e,) = _events(session_factory)
    assert (e.action, e.client_code, e.user_id) == ("login_not_allowed", "STRANGER9", None)


def test_no_secrets_or_raw_ip_in_audit(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    client.post("/api/auth/login", json={**OWNER, "mpin": "0000"}, headers=UA)
    client.post("/api/auth/login", json=OWNER, headers=UA)
    cols = AuditEvent.__table__.columns.keys()
    dump = str(
        [[getattr(e, c) for c in cols if c != "created_at"] for e in _events(session_factory)]
    )
    for secret in ("1111", "0000", "123456", "eyJ", "testclient", "test-api-key"):
        assert secret not in dump
    assert audit.hash_ip("testclient") in dump


def test_activity_is_per_user(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json=FRIEND)
    acts = client.get("/api/auth/activity").json()
    assert [a["action"] for a in acts] == ["login_ok", "api_key_saved"]


def test_activity_requires_login(client: TestClient) -> None:
    assert client.get("/api/auth/activity").status_code == 401
