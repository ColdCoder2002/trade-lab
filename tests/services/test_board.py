"""Signal Board scan, proven records and retention."""

import json
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import BoardDay, BoardRow, StrategyProven
from backend.services import board, candles, pattern_scan, series
from tests.conftest import seed_instruments

IST = ZoneInfo("Asia/Kolkata")
LAST = date(2026, 11, 20)


def bars(n: int = 420, last: date = LAST, bounce: bool = True) -> list[series.Bar]:
    """A long slide, then (optionally) a sharp three-day bounce at the end."""
    out: list[series.Bar] = []
    d = last
    days: list[date] = []
    while len(days) < n:
        if d.weekday() < 5:
            days.append(d)
        d -= timedelta(days=1)
    days.reverse()
    price = 200000.0
    for i, day in enumerate(days):
        if bounce and i >= n - 3:
            price *= 1.07
        else:
            price *= 0.998 if i % 7 else 1.01
        p = int(price)
        ts = int(datetime(day.year, day.month, day.day, 9, 15, tzinfo=IST).timestamp())
        out.append(
            series.Bar(ts, p, int(p * 1.01), int(p * 0.99), p, 100000 * (3 if i >= n - 3 else 1))
        )
    return out


def store(factory: sessionmaker[Session], **kw: object) -> None:
    seed_instruments(factory)
    with factory() as db:
        candles.save(db, "99926000", "1d", bars(bounce=False))  # Nifty 50 sets the board day
        candles.save(db, "2885", "1d", bars(**kw))  # type: ignore[arg-type]
        candles.save(db, "11536", "1d", bars(bounce=False))
        candles.save(db, "3045", "1d", bars(last=LAST - timedelta(days=7)))  # not updated
        db.commit()


def test_scan_finds_fresh_signals() -> None:
    res = {r.side: r for r in board.scan_bars(bars(), {})}
    assert "bull" in res and res["bull"].score > 0
    assert all(0 <= h.age < 5 for h in res["bull"].hits)
    assert len({h.strategy_id for h in res["bull"].hits}) == len(res["bull"].hits)


def test_batches_resume_and_reruns_replace(session_factory: sessionmaker[Session]) -> None:
    store(session_factory)
    tick = iter(range(1000))
    clock = lambda: float(next(tick))  # noqa: E731
    with session_factory() as db:
        assert board.stock_tokens(db) == ["11536", "2885", "3045"]
        first, day = board.board_batch(db, None, 0.5, LAST, clock)
        assert day == LAST and first.processed == 1 and not first.done
        cursor = first.next_cursor
        while True:
            res, _ = board.board_batch(db, cursor, 0.5, LAST, clock)
            cursor = res.next_cursor
            if res.done:
                break
        meta = db.get(BoardDay, LAST)
        assert meta is not None and meta.done and meta.stocks == 2  # SBIN is a week old
        rows = db.query(BoardRow).all()
        assert {r.token for r in rows} <= {"2885", "11536"}
        reliance = "2885"
        bull = [r for r in rows if r.token == reliance and r.side == "bull"]
        assert bull and bull[0].score > 0 and json.loads(bull[0].hits)
        assert bull[0].change_bp > 600  # the last candle rose 7%
        count = len(rows)
        board.board_batch(db, None, 50, LAST)
        assert db.query(BoardRow).count() == count  # same day again: replaced, not doubled
        assert board.latest_day(db) == LAST and board.days(db) == [LAST]


def test_proven_records_and_weights(session_factory: sessionmaker[Session]) -> None:
    store(session_factory)
    with session_factory() as db:
        res = board.proven_batch(db, None, 50, LAST)
        assert res.done and res.processed == 3
        row = db.get(StrategyProven, "2885")
        assert row is not None
        data = json.loads(row.data)
        assert set(data) == {s.id for s in board.board_strategies()}
        proven = board.load_proven(db, "2885")
        p = next(iter(proven.values()))
        assert p.trades >= 0 and p.buy_hold_pct is not None


def test_purge_keeps_90_days(session_factory: sessionmaker[Session]) -> None:
    store(session_factory)
    with session_factory() as db:
        board.board_batch(db, None, 50, LAST)
        assert board.purge(db, LAST + timedelta(days=89)) == 0
        assert board.purge(db, LAST + timedelta(days=91)) > 0
        assert db.query(BoardDay).count() == 0


@pytest.mark.parametrize("side", ["bull", "bear"])
def test_rows_are_ordered_by_score(session_factory: sessionmaker[Session], side: str) -> None:
    store(session_factory)
    with session_factory() as db:
        board.board_batch(db, None, 50, LAST)
        scores = [r.score for r, _ in board.rows(db, LAST, side)]
        assert scores == sorted(scores, reverse=True)


def test_weekly_patterns_only_when_the_week_closes(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    store(session_factory)
    weekly: list[str] = []

    def save_week(db: Session, token: str, bars: list[series.Bar]) -> int:
        weekly.append(token)
        return 0

    monkeypatch.setattr(pattern_scan, "save_week", save_week)
    with session_factory() as db:
        board.board_batch(db, None, 50, LAST)  # a Friday
        assert sorted(weekly) == ["11536", "2885"]  # SBIN is not updated to the day
        weekly.clear()
        monkeypatch.setattr(board, "board_day", lambda db, today: LAST - timedelta(days=1))
        db.query(BoardRow).delete()
        board.board_batch(db, None, 50, LAST)  # Thursday: the week is still open
        assert weekly == []
