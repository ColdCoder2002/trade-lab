import os

import pytest
from cryptography.exceptions import InvalidTag

from backend.core import config, crypto


def test_roundtrip_and_random_nonce() -> None:
    key = os.urandom(32)
    a, b = crypto.encrypt("secret-token", key), crypto.encrypt("secret-token", key)
    assert a != b
    assert b"secret-token" not in a
    assert crypto.decrypt(a, key) == "secret-token"


def test_tamper_and_wrong_key_fail() -> None:
    key = os.urandom(32)
    blob = bytearray(crypto.encrypt("x", key))
    with pytest.raises(InvalidTag):
        crypto.decrypt(bytes(blob), os.urandom(32))
    blob[-1] ^= 1
    with pytest.raises(InvalidTag):
        crypto.decrypt(bytes(blob), key)


def test_allowlist_is_normalized() -> None:
    assert config.allowed_client_codes() == {"OWNER1", "FRIEND2"}


@pytest.mark.parametrize("value", ["", "not-base64!!", "c2hvcnQ="])
def test_bad_session_key(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("SESSION_ENC_KEY", value)
    with pytest.raises(config.ConfigError):
        config.session_key()
