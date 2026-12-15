"""Telegram side of the live calls: /pause and /resume, and the buttons under a call
(Paper trade, Pause today). A chat acts only for the user it is linked to."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core import config
from backend.db.models import TelegramLink, User
from backend.fno.calls import service as calls
from backend.fno.paper import service as paper
from backend.fno.paper.orders import OrderError
from backend.fno.paper.prices import AngelFnoPrices
from backend.integrations import telegram
from backend.integrations.angel import AngelClient, AngelError
from backend.paper import clock
from backend.services import api_keys, sessions


def user_of_chat(db: Session, chat_id: int) -> User | None:
    link = db.scalar(select(TelegramLink).where(TelegramLink.chat_id == chat_id))
    return db.get(User, link.user_id) if link is not None else None


def command(db: Session, chat_id: int, cmd: str) -> bool:
    """/pause: no calls to you today; /resume: calls again. True when handled."""
    if cmd not in ("/pause", "/resume"):
        return False
    user = user_of_chat(db, chat_id)
    if user is None:
        telegram.send(chat_id, "This chat is not linked to Trade-Lab.")
        return True
    today = clock.ist_day(paper.now_ts())
    calls.set_pause(db, user.id, today if cmd == "/pause" else None)
    telegram.send(
        chat_id,
        "⏸ F&amp;O calls paused for today. Send /resume to get them again."
        if cmd == "/pause"
        else "▶️ F&amp;O calls are on again.",
    )
    return True


def tap(db: Session, chat_id: int, data: str) -> str:
    """A button under a call; returns the short answer Telegram shows."""
    user = user_of_chat(db, chat_id)
    if user is None:
        return "This chat is not linked to Trade-Lab."
    if data == "fc:pause":
        calls.set_pause(db, user.id, clock.ist_day(paper.now_ts()))
        return "Calls paused for today. /resume to undo."
    if data.startswith("fc:take:") and data[8:].isdigit():
        return _take(db, user, int(data[8:]))
    return "Unknown button."


def _take(db: Session, user: User, call_id: int) -> str:
    """Your own Angel session prices the order, as in the app."""
    try:
        key = config.session_key()
    except config.ConfigError:
        return "Not set up."
    session = sessions.latest_for_client(db, user.client_code)
    api_key = api_keys.for_user(user, key)
    if session is None or api_key is None:
        return "Log in to Trade-Lab first (your Angel session has ended)."
    client = AngelClient(api_key, sessions.angel_jwt(session, key))
    try:
        calls.take(
            db,
            user.id,
            call_id,
            AngelFnoPrices(client, calls.NIFTY.index_token),
            paper.now_ts(),
        )
    except OrderError as exc:
        db.rollback()
        return str(exc)[:190]
    except AngelError:
        db.rollback()
        return "Angel did not answer. Try again from the app."
    return "✅ Paper trade placed."
