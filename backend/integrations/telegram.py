"""Telegram Bot API: send (with buttons, as a reply), edit, answer a button tap. Never raises;
the token never reaches logs."""

import logging
from typing import Any

import httpx

from backend.core import config

log = logging.getLogger("trade_lab.telegram")
API = "https://api.telegram.org"

# a row of buttons: (text, url) opens a page, (text, None, data) is a tap the bot answers
Button = tuple[str, str | None] | tuple[str, str | None, str]
Keyboard = list[list[Button]]


def _markup(buttons: Keyboard | None) -> dict[str, Any] | None:
    if not buttons:
        return None
    rows = []
    for row in buttons:
        out = []
        for b in row:
            if b[1]:
                out.append({"text": b[0], "url": b[1]})
            elif len(b) > 2:
                out.append({"text": b[0], "callback_data": b[2][:64]})
        rows.append(out)
    return {"inline_keyboard": rows}


def _call(method: str, body: dict[str, Any]) -> dict[str, Any] | None:
    token = config.telegram_token()
    if not token:
        return None
    try:
        res = httpx.post(f"{API}/bot{token}/{method}", json=body, timeout=6)
    except httpx.HTTPError as exc:
        log.warning("telegram_call_failed", extra={"method": method, "error": type(exc).__name__})
        return None
    if res.status_code != 200:
        log.warning("telegram_call_failed", extra={"method": method, "status": res.status_code})
        return None
    data = res.json()
    return data if isinstance(data, dict) else None


def send_message(
    chat_id: int,
    text: str,
    buttons: Keyboard | None = None,
    reply_to: int | None = None,
    silent: bool = False,
) -> int | None:
    """The new message's id, or None when it was not sent. `silent`: no sound."""
    body: dict[str, Any] = {
        "chat_id": chat_id,
        "text": text[:4000],
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    if silent:
        body["disable_notification"] = True
    if (m := _markup(buttons)) is not None:
        body["reply_markup"] = m
    if reply_to is not None:
        body["reply_parameters"] = {"message_id": reply_to, "allow_sending_without_reply": True}
    data = _call("sendMessage", body)
    result = data.get("result") if data else None
    mid = result.get("message_id") if isinstance(result, dict) else None
    return mid if isinstance(mid, int) else None


def send(chat_id: int, text: str) -> bool:
    return send_message(chat_id, text) is not None


def edit_message(chat_id: int, message_id: int, text: str, buttons: Keyboard | None = None) -> bool:
    body: dict[str, Any] = {
        "chat_id": chat_id,
        "message_id": message_id,
        "text": text[:4000],
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    if (m := _markup(buttons)) is not None:
        body["reply_markup"] = m
    return _call("editMessageText", body) is not None


def answer_callback(callback_id: str, text: str | None = None) -> bool:
    body: dict[str, Any] = {"callback_query_id": callback_id}
    if text:
        body["text"] = text[:200]
    return _call("answerCallbackQuery", body) is not None
