import os

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import User
from backend.services import api_keys

KEY = os.urandom(32)


def make_user(db: Session, code: str) -> User:
    user = User(client_code=code, name="")
    db.add(user)
    db.flush()
    return user


def test_no_key_by_default(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        user = make_user(db, "OWNER1")
        assert not api_keys.has_key(user)
        assert api_keys.get(user, KEY) is None


def test_saved_encrypted_and_read_back(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        user = make_user(db, "OWNER1")
        api_keys.save(db, user, "AbC123xy", KEY)
        db.commit()
    with session_factory() as db:
        user = db.query(User).filter_by(client_code="OWNER1").one()
        assert api_keys.has_key(user)
        assert user.api_key_enc is not None
        assert b"AbC123xy" not in user.api_key_enc
        assert api_keys.get(user, KEY) == "AbC123xy"


def test_keys_stay_per_user(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        owner, friend = make_user(db, "OWNER1"), make_user(db, "FRIEND2")
        api_keys.save(db, owner, "ownerKey1", KEY)
        api_keys.save(db, friend, "friendKey2", KEY)
        assert api_keys.get(owner, KEY) == "ownerKey1"
        assert api_keys.get(friend, KEY) == "friendKey2"


def test_change_replaces_old_key(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        user = make_user(db, "OWNER1")
        api_keys.save(db, user, "firstKey1", KEY)
        api_keys.save(db, user, "secondKey2", KEY)
        assert api_keys.get(user, KEY) == "secondKey2"


@pytest.mark.parametrize("bad", ["", "abc", "has space1", "x" * 65, "key;drop", "ключ12345"])
def test_bad_format_rejected(session_factory: sessionmaker[Session], bad: str) -> None:
    with session_factory() as db:
        user = make_user(db, "OWNER1")
        with pytest.raises(ValueError):
            api_keys.save(db, user, bad, KEY)
        assert not api_keys.has_key(user)
