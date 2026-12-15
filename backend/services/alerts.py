"""Telegram alerts: link a chat with a one-time code, then send fills, stops, the morning board,
auto-trade results and system warnings to the users who want them."""

import logging
import secrets
import time
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core import config
from backend.db.models import PaperFill, PaperOrder, TelegramLink, User
from backend.integrations import telegram
from backend.services import pattern_alerts

log = logging.getLogger("trade_lab.alerts")

KINDS = ("fills", "stops", "board", "patterns", "auto", "system")
CODE_TTL_S = 15 * 60


def enabled() -> bool:
    return config.telegram_token() is not None


def link_of(db: Session, user_id: int) -> TelegramLink | None:
    return db.get(TelegramLink, user_id)


def start_link(db: Session, user_id: int) -> str:
    """A fresh one-time code; the user sends `/start CODE` to the bot."""
    row = link_of(db, user_id) or TelegramLink(user_id=user_id, alerts=",".join(KINDS))
    row.code = secrets.token_hex(4).upper()
    row.code_expires = int(time.time()) + CODE_TTL_S
    db.add(row)
    db.commit()
    return row.code


def unlink(db: Session, user_id: int) -> None:
    row = link_of(db, user_id)
    if row is not None:
        row.chat_id, row.code, row.linked_at = None, None, None
        db.commit()


OWNER_ONLY = ("system",)


def kinds_for(is_owner: bool) -> tuple[str, ...]:
    """Alert kinds a user may pick; system warnings are for the owner only."""
    return KINDS if is_owner else tuple(k for k in KINDS if k not in OWNER_ONLY)


def set_alerts(db: Session, user_id: int, kinds: list[str]) -> list[str]:
    row = link_of(db, user_id) or TelegramLink(user_id=user_id)
    row.alerts = ",".join(k for k in KINDS if k in kinds)
    db.add(row)
    db.commit()
    return [k for k in row.alerts.split(",") if k]


def handle_update(db: Session, update: dict[str, object], now: int | None = None) -> None:
    """Bot webhook: `/start CODE` links this chat, `/stop` unlinks it; a tap on a pattern
    alert's Why? / Less button shows or hides its reasons."""
    tap = update.get("callback_query")
    if isinstance(tap, dict):
        _tap(db, tap)
        return
    msg = update.get("message")
    if not isinstance(msg, dict):
        return
    chat = msg.get("chat")
    text = msg.get("text")
    if not isinstance(chat, dict) or not isinstance(text, str):
        return
    chat_id = chat.get("id")
    if not isinstance(chat_id, int):
        return
    parts = text.strip().split()
    cmd = parts[0].split("@")[0].lower() if parts else ""
    if cmd == "/start" and len(parts) > 1:
        code = parts[1].strip().upper()[:16]
        row = db.scalar(select(TelegramLink).where(TelegramLink.code == code))
        if row is None or (row.code_expires or 0) < (now or int(time.time())):
            telegram.send(chat_id, "That code is not valid any more. Make a new one in Trade-Lab.")
            return
        row.chat_id, row.code, row.code_expires = chat_id, None, None
        row.linked_at = datetime.now(UTC)
        db.commit()
        telegram.send(chat_id, "✅ Linked to Trade-Lab. Paper trading alerts will come here.")
        return
    if cmd in ("/pause", "/resume"):
        from backend.fno.calls import bot  # here: the calls import this module

        bot.command(db, chat_id, cmd)
        return
    if cmd == "/stop":
        for row in db.scalars(select(TelegramLink).where(TelegramLink.chat_id == chat_id)):
            row.chat_id, row.linked_at = None, None
        db.commit()
        telegram.send(chat_id, "Alerts stopped. Link again from Trade-Lab any time.")
        return
    telegram.send(
        chat_id, "Open Trade-Lab → Paper → Funds → Telegram alerts, then tap Link to connect."
    )


def _tap(db: Session, tap: dict[object, object]) -> None:
    tap_id, data, msg = tap.get("id"), tap.get("data"), tap.get("message")
    if not isinstance(tap_id, str):
        return
    chat = msg.get("chat") if isinstance(msg, dict) else None
    chat_id = chat.get("id") if isinstance(chat, dict) else None
    message_id = msg.get("message_id") if isinstance(msg, dict) else None
    if isinstance(chat_id, int) and isinstance(data, str) and data.startswith("fc:"):
        from backend.fno.calls import bot  # here: the calls import this module

        telegram.answer_callback(tap_id, bot.tap(db, chat_id, data))
        return
    if isinstance(chat_id, int) and isinstance(message_id, int) and isinstance(data, str):
        pattern_alerts.tap(db, chat_id, message_id, data)
    telegram.answer_callback(tap_id)


def notify(db: Session, user_id: int, kind: str, text: str) -> bool:
    if not enabled():
        return False
    row = link_of(db, user_id)
    if row is None or row.chat_id is None or kind not in row.alerts.split(","):
        return False
    return telegram.send(row.chat_id, text)


def notify_login(db: Session, user_id: int, text: str) -> bool:
    """The morning login reminder goes to every linked chat: without a login nothing else works."""
    if not enabled():
        return False
    row = link_of(db, user_id)
    return row is not None and row.chat_id is not None and telegram.send(row.chat_id, text)


def notify_owner(db: Session, kind: str, text: str) -> bool:
    owner = db.scalar(select(User).where(User.client_code == config.owner_client_code()))
    return notify(db, owner.id, kind, text) if owner is not None else False


def _rs(v: Decimal) -> str:
    return f"₹{v:,.2f}"


def fill_text(f: PaperFill, o: PaperOrder | None) -> tuple[str, str]:
    """(kind, message) for a paper fill."""
    product = {"MIS": "Intraday", "MTF": "MTF"}.get(f.product, "Delivery")
    role = o.role if o is not None else "ENTRY"
    head = {
        "STOP": "🛑 Stop-loss hit",
        "TARGET": "🎯 Target hit",
        "SQUAREOFF": "⏱ Auto square-off",
    }.get(role, "✅ Paper order filled")
    if o is not None and o.source == "system" and role == "EXIT":
        head = "⚠️ MTF forced exit"
    verb = "Bought" if f.side == "buy" else "Sold"
    text = (
        f"<b>{head}</b>\n{verb} {f.qty} <b>{f.symbol}</b> @ {_rs(f.price)} · {product}\n"
        f"Charges {_rs(f.charges)}"
    )
    return ("stops" if role in ("STOP", "SQUAREOFF") or head.startswith("⚠️") else "fills"), text


def fills(db: Session, user_id: int, new: list[PaperFill]) -> None:
    if not new or not enabled():
        return
    for f in new:
        kind, text = fill_text(f, db.get(PaperOrder, f.order_id))
        notify(db, user_id, kind, text)
