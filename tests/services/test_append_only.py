"""Fills kept in memory between requests stay readable whatever the request does next."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import User
from backend.fno.paper import service
from tests.api import test_fno_paper as paper

ready, _market_time = paper.ready, paper._market_time


def test_a_rollback_never_empties_the_kept_rows(
    ready: TestClient, session_factory: sessionmaker[Session]
) -> None:
    assert ready.post("/api/fno/paper/orders", json=paper.BUY).status_code == 200
    service.forget_fills()
    with session_factory() as db:
        uid = db.scalar(select(User.id).where(User.client_code == "OWNER1"))
        assert uid is not None and len(service.fills(db, uid)) == 1
        db.rollback()
    with session_factory() as db:
        assert [f.qty for f in service.fills(db, uid)] == [65]
