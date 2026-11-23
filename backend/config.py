"""Environment settings."""

import base64
import os


class ConfigError(Exception):
    def __init__(self, name: str) -> None:
        super().__init__(f"missing or invalid env var: {name}")
        self.name = name


def _required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise ConfigError(name)
    return value


def angel_api_key() -> str:
    return _required("ANGEL_API_KEY")


def allowed_client_codes() -> frozenset[str]:
    raw = _required("ALLOWED_CLIENT_CODES")
    codes = frozenset(c.strip().upper() for c in raw.split(",") if c.strip())
    if not codes:
        raise ConfigError("ALLOWED_CLIENT_CODES")
    return codes


def session_key() -> bytes:
    try:
        key = base64.b64decode(_required("SESSION_ENC_KEY"), validate=True)
    except ValueError as exc:
        raise ConfigError("SESSION_ENC_KEY") from exc
    if len(key) != 32:
        raise ConfigError("SESSION_ENC_KEY")
    return key
