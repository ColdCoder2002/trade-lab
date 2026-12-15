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


def angel_api_key_or_none() -> str | None:
    return os.environ.get("ANGEL_API_KEY", "").strip() or None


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


def owner_client_code() -> str:
    """The first code in ALLOWED_CLIENT_CODES is the owner."""
    raw = _required("ALLOWED_CLIENT_CODES")
    first = next((c.strip().upper() for c in raw.split(",") if c.strip()), "")
    if not first:
        raise ConfigError("ALLOWED_CLIENT_CODES")
    return first


def cron_secret() -> str:
    value = _required("CRON_SECRET")
    if len(value) < 32:
        raise ConfigError("CRON_SECRET")
    return value


def telegram_token() -> str | None:
    """Bot token from @BotFather; alerts are off without it."""
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip() or None


def telegram_bot_name() -> str | None:
    """The bot's @username (without @), for the t.me link."""
    return os.environ.get("TELEGRAM_BOT_USERNAME", "").strip().lstrip("@") or None


def telegram_webhook_secret() -> str:
    value = _required("TELEGRAM_WEBHOOK_SECRET")
    if len(value) < 32:
        raise ConfigError("TELEGRAM_WEBHOOK_SECRET")
    return value


def app_url() -> str:
    """The app's public address, for links in Telegram messages."""
    return os.environ.get("APP_URL", "").strip().rstrip("/") or "https://trade-lab-nse.vercel.app"


def github_dispatch_token() -> str | None:
    """Fine-grained GitHub token limited to this repository's Actions (read and write), used
    only to start the daily workflow on time."""
    return os.environ.get("GITHUB_DISPATCH_TOKEN", "").strip() or None


def github_repo() -> str:
    return os.environ.get("GITHUB_REPO", "").strip() or "ColdCoder2002/trade-lab"


def relay_key() -> bytes:
    """AES-256-GCM key shared with the Cloudflare live relay (workers/live)."""
    try:
        key = base64.b64decode(_required("RELAY_KEY"), validate=True)
    except ValueError as exc:
        raise ConfigError("RELAY_KEY") from exc
    if len(key) != 32:
        raise ConfigError("RELAY_KEY")
    return key


def relay_url() -> str:
    """The relay's WebSocket address, e.g. wss://trade-lab-live.<account>.workers.dev/ws."""
    value = _required("RELAY_URL")
    if not value.startswith("wss://") and not value.startswith("ws://localhost"):
        raise ConfigError("RELAY_URL")
    return value


def watcher_url() -> str | None:
    """The Cloudflare calls watcher (workers/calls), e.g. https://trade-lab-calls.<account>
    .workers.dev; switching a strategy on wakes it. Optional: its morning alarm starts it too."""
    value = os.environ.get("WATCHER_URL", "").strip()
    return value if value.startswith("https://") else None
