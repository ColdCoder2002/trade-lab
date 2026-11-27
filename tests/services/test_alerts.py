from decimal import Decimal

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import PaperFill, PaperOrder, User
from backend.integrations import telegram
from backend.services import alerts

SENT: list[tuple[int, str]] = []


@pytest.fixture
def db(session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch) -> Session:
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    SENT.clear()

    def fake_send(chat: int, text: str) -> bool:
        SENT.append((chat, text))
        return True

    monkeypatch.setattr(telegram, "send", fake_send)
    s = session_factory()
    s.add(User(id=1, client_code="OWNER1"))
    s.commit()
    return s


def msg(text: str, chat: int = 555) -> dict[str, object]:
    return {"message": {"chat": {"id": chat}, "text": text}}


def test_link_with_a_one_time_code_then_alert_and_stop(db: Session) -> None:
    code = alerts.start_link(db, 1)
    alerts.handle_update(db, msg(f"/start {code.lower()}"))
    link = alerts.link_of(db, 1)
    assert link is not None and link.chat_id == 555 and link.code is None
    assert "Linked" in SENT[-1][1]
    assert alerts.notify(db, 1, "fills", "hello") is True and SENT[-1] == (555, "hello")
    alerts.set_alerts(db, 1, ["stops"])
    assert alerts.notify(db, 1, "fills", "muted") is False
    alerts.handle_update(db, msg("/stop"))
    assert alerts.link_of(db, 1).chat_id is None  # type: ignore[union-attr]
    assert alerts.notify(db, 1, "stops", "x") is False


def test_bad_or_expired_codes_do_not_link(db: Session) -> None:
    code = alerts.start_link(db, 1)
    alerts.handle_update(db, msg("/start WRONG"))
    alerts.handle_update(db, msg(f"/start {code}"), now=10**12)  # long after it expired
    assert alerts.link_of(db, 1).chat_id is None  # type: ignore[union-attr]
    assert all("not valid" in t for _, t in SENT)
    alerts.handle_update(db, {"edited_message": {}})  # ignored
    alerts.handle_update(db, msg("hi"))
    assert "Link" in SENT[-1][1]


def test_no_token_means_no_alerts(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    alerts.handle_update(db, msg(f"/start {alerts.start_link(db, 1)}"))
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN")
    assert alerts.notify(db, 1, "fills", "x") is False


def test_fill_messages_by_role() -> None:
    f = PaperFill(
        order_id=1,
        symbol="HAL",
        side="sell",
        product="CNC",
        qty=3,
        price=Decimal("4800"),
        charges=Decimal("12.5"),
    )
    kind, text = alerts.fill_text(f, PaperOrder(role="STOP", source="manual"))
    assert kind == "stops" and "Stop-loss hit" in text and "Sold 3 <b>HAL</b> @ ₹4,800.00" in text
    kind, text = alerts.fill_text(f, PaperOrder(role="EXIT", source="system"))
    assert kind == "stops" and "MTF forced exit" in text
    kind, _ = alerts.fill_text(f, PaperOrder(role="ENTRY", source="manual"))
    assert kind == "fills"
