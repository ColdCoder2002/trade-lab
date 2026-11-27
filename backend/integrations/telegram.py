"""Telegram Bot API: send a message. Never raises; the token never reaches logs."""

import logging

import httpx

from backend.core import config

log = logging.getLogger("trade_lab.telegram")
API = "https://api.telegram.org"


def send(chat_id: int, text: str) -> bool:
    token = config.telegram_token()
    if not token:
        return False
    try:
        res = httpx.post(
            f"{API}/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": text[:4000],
                "parse_mode": "HTML",
                "disable_web_page_preview": True,
            },
            timeout=6,
        )
    except httpx.HTTPError as exc:
        log.warning("telegram_send_failed", extra={"error": type(exc).__name__})
        return False
    if res.status_code != 200:
        log.warning("telegram_send_failed", extra={"status": res.status_code})
        return False
    return True
