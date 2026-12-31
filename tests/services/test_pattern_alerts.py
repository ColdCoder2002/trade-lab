"""Telegram alerts for top pattern signals: announce once, edit the status line, reply on the
buy and the exit, evening summary only to chats that got something, Why? / Less taps."""

from datetime import date
from typing import Any

import pytest
from sqlalchemy import event, select
from sqlalchemy.orm import Session, sessionmaker

from backend.analytics.patterns.edge import edges
from backend.db.models import (
    PatternAlert,
    PatternEdge,
    PatternHit,
    PatternSignal,
    TelegramLink,
    User,
)
from backend.integrations import telegram
from backend.services import (
    alerts,
    candles,
    instruments,
    pattern_alerts,
    pattern_journal,
    pattern_scan,
    series,
)
from backend.services.pattern_edges import bars_of, dumps
from tests.api.test_patterns import history

N = 403  # a hammer forms on the last candle of the first N (index 402)
ROWS = history(N + 20)
DAYS = [series.ist(b.ts).date() for b in ROWS]
NAMES = {"RELIANCE": "Reliance Industries Ltd."}


class Bot:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.next_id = 100

    def send_message(
        self, chat: int, text: str, buttons: Any = None, reply_to: int | None = None
    ) -> int:
        self.next_id += 1
        self.calls.append(
            (
                "send",
                {
                    "chat": chat,
                    "text": text,
                    "buttons": buttons,
                    "reply_to": reply_to,
                    "id": self.next_id,
                },
            )
        )
        return self.next_id

    def edit_message(self, chat: int, mid: int, text: str, buttons: Any = None) -> bool:
        self.calls.append(("edit", {"chat": chat, "id": mid, "text": text, "buttons": buttons}))
        return True

    def answer_callback(self, tap_id: str, text: str | None = None) -> bool:
        self.calls.append(("answer", {"id": tap_id}))
        return True

    def of(self, kind: str) -> list[dict[str, Any]]:
        return [c for k, c in self.calls if k == kind]


@pytest.fixture
def bot(monkeypatch: pytest.MonkeyPatch) -> Bot:
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    b = Bot()
    monkeypatch.setattr(telegram, "send_message", b.send_message)
    monkeypatch.setattr(telegram, "edit_message", b.edit_message)
    monkeypatch.setattr(telegram, "answer_callback", b.answer_callback)
    return b


def seed(factory: sessionmaker[Session], upto: int) -> None:
    with factory() as db:
        instruments.replace_master(
            db,
            [instruments.MasterItem("2885", "RELIANCE", "Reliance Industries Ltd.", "EQ", "Oil")],
            {"NIFTY500": ["RELIANCE"]},
        )
        candles.save(db, "2885", "1d", ROWS[:upto])
        e = edges(bars_of(ROWS[:N]), [b.ts for b in ROWS[:N]])
        tok = "2885"  # instrument token
        db.add(PatternEdge(token=tok, data=dumps(e), first_ts=0, last_ts=1))
        db.add(
            PatternHit(day=DAYS[N - 1], token=tok, pattern="hammer", side="bull", state="confirmed")
        )
        db.add(User(id=1, client_code="OWNER1"))
        db.add(TelegramLink(user_id=1, chat_id=555, alerts="fills,patterns"))
        db.commit()


def night(factory: sessionmaker[Session], upto: int, today: date) -> pattern_alerts.AlertResult:
    with factory() as db:
        candles.save(db, "2885", "1d", ROWS[:upto])
        db.commit()
        pattern_journal.run(db, None, 50)
        return pattern_alerts.run(db, today, NAMES)


def test_announce_then_bought_then_target(session_factory: sessionmaker[Session], bot: Bot) -> None:
    seed(session_factory, N)
    first = night(session_factory, N, DAYS[N - 1])
    assert (first.sent, first.edited, first.replies, first.summaries) == (1, 0, 0, 1)
    alert = bot.of("send")[0]
    assert alert["chat"] == 555 and "🟢 <b>New pattern · RELIANCE</b>" in alert["text"]
    assert "RELIANCE's ★" in alert["text"] and "Buy above <b>₹" in alert["text"]
    assert "🛑 SL" in alert["text"] and "🎯 Target" in alert["text"]
    assert "⏳ Waiting for the price to cross" in alert["text"]
    labels = [b[0] for b in alert["buttons"][0]]
    assert labels == ["📊 Chart", "🔍 Why?", "📓 Journal"]
    assert alert["buttons"][0][1][2].startswith("why:")
    assert "📓 <b>Journal" in bot.of("send")[1]["text"]  # the evening summary

    again = night(session_factory, N, DAYS[N - 1])  # the fallback run the same evening
    assert (again.sent, again.edited, again.replies, again.summaries) == (0, 0, 0, 0)

    # next day the price breaks above the hammer's high: bought, status edited, reply
    bot.calls.clear()
    nxt = night(session_factory, N + 1, DAYS[N])
    assert (nxt.sent, nxt.edited, nxt.replies) == (0, 1, 1)
    assert "🔵 Running · day 1" in bot.of("edit")[0]["text"] and "▰" in bot.of("edit")[0]["text"]
    reply = bot.of("send")[0]
    assert reply["reply_to"] == alert["id"] and "🔵 <b>Bought · RELIANCE at ₹" in reply["text"]

    # the rise reaches the target: status edited again and an exit reply
    bot.calls.clear()
    end = night(session_factory, N + 12, DAYS[N + 11])
    assert end.replies == 1 and "🎯 Target hit" in bot.of("edit")[0]["text"]
    assert "🎯 Target hit · <b>RELIANCE</b>" in bot.of("send")[0]["text"]
    with session_factory() as db:
        a = db.scalar(select(PatternAlert))
        assert a is not None and a.status == "target"


def test_old_signals_cost_no_queries(session_factory: sessionmaker[Session], bot: Bot) -> None:
    """A query and a commit per announced signal made the job time out (28-30 Dec 2026)."""
    seed(session_factory, N)
    night(session_factory, N, DAYS[N - 1])

    def count(extra: int) -> int:
        with session_factory() as db:
            candles.save(db, "2885", pattern_scan.TAIL, ROWS[N - 80 : N])  # as the scan leaves it
            for i in range(extra):  # more signals already announced, nothing new on them
                sig = PatternSignal(
                    token="2885",  # noqa: S106
                    symbol="RELIANCE",
                    pattern="hammer",
                    formed=DAYS[i],
                    rank=1,
                    edge_avg=1,
                    edge_trades=9,
                    edge_win=60,
                    checks=None,
                    done=True,
                )
                db.add(sig)
                db.flush()
                key = pattern_alerts.status_key(None)
                db.add(
                    PatternAlert(
                        signal_id=sig.id, user_id=1, chat_id=555, message_id=900 + i, status=key
                    )
                )
            db.commit()
        n = [0]

        def spy(*_a: Any) -> None:
            n[0] += 1

        engine = session_factory.kw["bind"]
        event.listen(engine, "before_cursor_execute", spy)
        with session_factory() as db:
            res = pattern_alerts.run(db, DAYS[N - 1], NAMES)
        event.remove(engine, "before_cursor_execute", spy)
        assert (res.sent, res.edited, res.replies) == (0, 0, 0)
        return n[0]

    assert count(0) == count(20)


def test_late_linked_friend_gets_the_catch_up_and_summary_alone(
    session_factory: sessionmaker[Session], bot: Bot
) -> None:
    seed(session_factory, N)
    night(session_factory, N, DAYS[N - 1])
    with session_factory() as db:
        db.add(User(id=2, client_code="FRIEND1"))
        db.add(TelegramLink(user_id=2, chat_id=777, alerts="patterns"))
        db.commit()
    bot.calls.clear()
    res = night(session_factory, N, DAYS[N - 1])
    assert (res.sent, res.summaries) == (1, 1)
    assert {c["chat"] for c in bot.of("send")} == {777}  # the owner is not sent it again


def test_why_button_expands_and_collapses_the_same_message(
    session_factory: sessionmaker[Session], bot: Bot
) -> None:
    seed(session_factory, N)
    night(session_factory, N, DAYS[N - 1])
    alert = bot.of("send")[0]
    data = alert["buttons"][0][1][2]
    tap: dict[str, object] = {
        "callback_query": {
            "id": "t1",
            "data": data,
            "message": {"chat": {"id": 555}, "message_id": alert["id"]},
        }
    }
    with session_factory() as db:
        alerts.handle_update(db, tap)
        why = bot.of("edit")[-1]
        assert why["id"] == alert["id"] and "<b>Why this pattern</b>" in why["text"]
        assert (
            "Beats a random buy on RELIANCE" in why["text"] and why["buttons"][0][1][0] == "🔼 Less"
        )
        assert bot.of("answer")[-1] == {"id": "t1"}
        less: dict[str, object] = {
            "callback_query": {
                "id": "t2",
                "data": why["buttons"][0][1][2],
                "message": {"chat": {"id": 555}, "message_id": alert["id"]},
            }
        }
        alerts.handle_update(db, less)
        assert "Why this pattern" not in bot.of("edit")[-1]["text"]
        # a tap from another chat on the same message id changes nothing
        n = len(bot.of("edit"))
        alerts.handle_update(
            db,
            {
                "callback_query": {
                    "id": "t3",
                    "data": data,
                    "message": {"chat": {"id": 999}, "message_id": alert["id"]},
                }
            },
        )
        assert len(bot.of("edit")) == n


def test_nothing_is_sent_to_people_who_turned_pattern_alerts_off(
    session_factory: sessionmaker[Session], bot: Bot
) -> None:
    seed(session_factory, N)
    with session_factory() as db:
        link = db.get(TelegramLink, 1)
        assert link is not None
        link.alerts = "fills"
        db.commit()
    res = night(session_factory, N, DAYS[N - 1])
    assert res.sent == 0 and bot.calls == []


def test_rupees_read_the_indian_way() -> None:
    assert pattern_alerts.inr(123456.5) == "₹1,23,456"
    assert pattern_alerts.inr(812.4) == "₹812.40"
    assert pattern_alerts.inr(-4950, True) == pattern_alerts.MINUS + "₹4,950"
    assert pattern_alerts.inr(1232, True) == "+₹1,232"


def test_sunday_report_of_the_week_just_ended(
    session_factory: sessionmaker[Session], bot: Bot
) -> None:
    from datetime import timedelta

    from backend.services import pattern_week

    seed(session_factory, N)
    night(session_factory, N + 12, DAYS[N + 11])  # bought the next day, target hit since
    with session_factory() as db:
        from backend.db.models import PatternTrade

        b1 = db.scalar(select(PatternTrade).where(PatternTrade.code == "B1"))
        assert b1 is not None and b1.status == "target" and b1.exit_day is not None
        sunday = b1.exit_day + timedelta(days=6 - b1.exit_day.weekday())
        assert (
            pattern_week.last_full_week(sunday)[0]
            <= b1.exit_day
            <= pattern_week.last_full_week(sunday)[1]
        )
        bot.calls.clear()
        assert pattern_alerts.weekly(db, sunday, NAMES) == 1
    text = bot.of("send")[0]["text"]
    assert text.startswith("📅 <b>Weekly report · ")
    assert "🎯 RELIANCE · Hammer · +₹" in text and "✅ Won <b>1 of 1</b>" in text
    assert "<b>All 4 ways this week</b>" in text and "🏅" in text
    assert "<b>Since the start</b>" in text and "B1 <b>+₹" in text
    labels = [b[0] for b in bot.of("send")[0]["buttons"][0]]
    assert labels == ["📓 Open Journal", "📊 This week"]


def test_week_bounds() -> None:
    from backend.services import pattern_week

    # a Wednesday: the week before; a Sunday: the week just ended
    assert pattern_week.last_full_week(date(2026, 12, 2)) == (
        date(2026, 11, 23),
        date(2026, 11, 27),
    )
    assert pattern_week.last_full_week(date(2026, 12, 6)) == (date(2026, 11, 30), date(2026, 12, 4))
