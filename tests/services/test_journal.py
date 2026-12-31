"""Signal Journal rule v2: results, exits, size segment, recording and own picks."""

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import BoardDay, BoardRow, Instrument, JournalEntry
from backend.services import candles, journal, series
from tests.conftest import seed_instruments

IST = ZoneInfo("Asia/Kolkata")
D0 = date(2026, 1, 2)  # signal day (Friday)
D = Decimal


def trading_days(start: date, n: int) -> list[date]:
    out: list[date] = []
    d = start
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


def bar(d: date, o: float, h: float, low: float, c: float) -> series.Bar:
    ts = int(datetime(d.year, d.month, d.day, 9, 15, tzinfo=IST).timestamp())
    return series.Bar(ts, int(o * 100), int(h * 100), int(low * 100), int(c * 100), 1000)


def path(start: float, step: float, n: int, first: date) -> list[series.Bar]:
    out: list[series.Bar] = []
    p = start
    for d in trading_days(first, n):
        out.append(bar(d, p, p + 1, p - 1, p + step))
        p += step
    return out


def closes(first: date, prices: Sequence[float]) -> list[series.Bar]:
    """Candles whose open = previous close, high / low 0.5 around the range."""
    out: list[series.Bar] = []
    prev = prices[0]
    for d, c in zip(trading_days(first, len(prices)), prices, strict=True):
        out.append(bar(d, prev, max(prev, c) + 0.5, min(prev, c) - 0.5, c))
        prev = c
    return out


def test_horizons_and_benchmark() -> None:
    days = trading_days(D0, 30)
    bars = [bar(days[0], 100, 101, 99, 100), *path(100, 1, 29, days[1])]
    bench = [bar(days[0], 1000, 1000, 1000, 1000), *path(1000, 2, 29, days[1])]
    r = journal.evaluate(bars, bench, "bull", D0, D(5), D(10))
    assert r.entry_day == days[1] and r.entry_price == 10000
    assert r.returns == {5: 500, 10: 1000, 20: 2000}
    assert r.bench == {5: 100, 10: 200, 20: 400}
    assert r.max_up == 2000 and r.max_down == -100
    assert r.exit is None and r.status == "open"  # still rising: no fixed target sells it


def test_trailing_stop_lets_a_winner_run_then_exits() -> None:
    prices = [
        100,
        100,
        *[100 + 3 * i for i in range(1, 16)],
        140,
        130,
        120,
    ]  # up to 145, then falls
    bars = closes(D0, prices)
    r = journal.evaluate(bars, [], "bull", D0, D(5), D(10))
    assert r.exit is not None and r.exit.reason == "TRAIL"
    assert r.exit.price == int(Decimal(14500) * D("0.9"))  # 10% under the best close of 145
    assert r.exit.price > 12000  # kept far more than a 10% target would have


def test_stop_gap_time_bear_and_target() -> None:
    days = trading_days(D0, 3)
    falling = [bar(days[0], 100, 100, 100, 100), bar(days[1], 100, 101, 94, 95)]
    s = journal.evaluate(falling, [], "bull", D0, D(5), D(10)).exit
    assert s is not None and s.reason == "STOP" and s.price == 9500 and s.held == 1
    gap = [
        bar(days[0], 100, 100, 100, 100),
        bar(days[1], 100, 101, 99, 100),
        bar(days[2], 90, 91, 89, 90),
    ]
    g = journal.evaluate(gap, [], "bull", D0, D(5), D(10)).exit
    assert g is not None and g.price == 9000  # opened below the stop: out at the open
    flat = closes(D0, [100.0] * 70)
    t = journal.evaluate(flat, [], "bull", D0, D(5), D(10))
    assert (
        t.exit is not None
        and t.exit.reason == "TIME"
        and t.exit.held == journal.MAX_HOLD
        and t.status == "done"
    )
    down = closes(D0, [100, 100, *[100 - 2 * i for i in range(1, 12)], 85, 95])
    b = journal.evaluate(down, [], "bear", D0, D(5), D(8)).exit
    assert b is not None and b.reason == "TRAIL" and b.price > 7800  # trail above the lowest close
    up = closes(D0, [100, 100, 104, 108, 112, 116])
    tg = journal.evaluate(up, [], "bull", D0, D(5), D(10), target=D(10)).exit
    assert tg is not None and tg.reason == "TARGET" and tg.price == 11000


def test_atr_sizes_the_stops() -> None:
    calm = closes(D0, [100 + (i % 2) * 0.4 for i in range(40)])
    wild = closes(D0, [100 + (i % 2) * 8 for i in range(40)])
    last = trading_days(D0, 40)[-1]
    a_calm, a_wild = journal.atr_pct(calm, last), journal.atr_pct(wild, last)
    assert a_calm < a_wild
    assert journal.stop_pct(a_calm) == D(3)  # floor
    assert journal.stop_pct(D(4)) == D(8) and journal.trail_pct(D(4)) == D(12)
    assert journal.stop_pct(D(10)) == D(12) and journal.trail_pct(D(10)) == D(20)  # caps
    assert journal.atr_pct(calm[:5], last) == journal.DEFAULT_ATR


def test_market_mood() -> None:
    up = path(100, 1, 80, date(2025, 1, 1))
    down = path(200, -1, 80, date(2025, 1, 1))
    last = series.ist(up[-1].ts).date()
    assert journal.market_mood(up, last) == "up"
    assert journal.market_mood(down, last) == "down"
    assert journal.market_mood(up[:10], last) == ""


def board(db: Session, day: date, scores: dict[str, int], side: str = "bull") -> None:
    db.add(BoardDay(day=day, score_version=2, stocks=3, done=True))
    for token, s in scores.items():
        db.add(
            BoardRow(
                day=day,
                token=token,
                side=side,
                score=s,
                families="trend",
                hits='[["rsi-30-70", 0]]',
                close=10000,
                change_bp=0,
            )
        )
    db.commit()


def test_size_segments(session_factory: sessionmaker[Session]) -> None:
    seed_instruments(session_factory)
    with session_factory() as db:
        assert journal.context(db, "2885") == journal.Context("large", "NIFTY100", "")
        assert journal.context(db, "3045") == journal.Context("small", "NIFTY500", "BANKNIFTY")


def test_record_board_once_top_rows_only(session_factory: sessionmaker[Session]) -> None:
    seed_instruments(session_factory)
    with session_factory() as db:
        board(db, D0, {"2885": 80, "11536": 45, "3045": 30})
        assert journal.record_board(db, D0) == 2  # SBIN under 40
        assert journal.record_board(db, D0) == 0  # once per day
        e = db.query(JournalEntry).order_by(JournalEntry.score.desc()).first()
        assert (
            e is not None and e.symbol == "RELIANCE" and e.source == "system" and e.user_id is None
        )
        assert e.cap == "large" and e.bench == "NIFTY100" and e.rule_version == 2
        assert (
            e.atr_pct == journal.DEFAULT_ATR
            and e.sl_pct == D(5)
            and e.trail_pct == D("7.5")
            and e.target_pct is None
        )
        assert journal.record_board(db, date(2026, 1, 9)) == 0  # no board that day


def test_fill_and_own_picks(session_factory: sessionmaker[Session]) -> None:
    seed_instruments(session_factory)
    with session_factory() as db:
        days = trading_days(D0, 25)
        candles.save(
            db, "2885", "1d", [bar(days[0], 100, 101, 99, 100), *path(100, 1, 24, days[1])]
        )
        candles.save(db, "99926012", "1d", path(1000, 1, 25, D0))  # Nifty 100
        db.commit()
        board(db, D0, {"2885": 80})
        journal.record_board(db, D0)
        assert journal.fill(db) == 1
        e = db.query(JournalEntry).one()
        assert e.status == "open" and e.r5 == 500 and e.n5 is not None and e.exit_day is None
        inst = db.query(Instrument).filter_by(symbol="RELIANCE").one()
        mine = journal.add_manual(db, 1, inst, "bull", None, D(25), " breakout of a base ")
        assert (
            mine.day == days[-1]
            and mine.reason == "breakout of a base"
            and mine.status == "waiting"
        )
        assert mine.sl_pct == journal.stop_pct(
            mine.atr_pct or journal.DEFAULT_ATR
        ) and mine.target_pct == D(25)
        with pytest.raises(ValueError):
            journal.add_manual(db, 1, inst, "bull", D(3), None, "again")
        tcs = db.query(Instrument).filter_by(symbol="TCS").one()
        with pytest.raises(ValueError):
            journal.add_manual(db, 1, tcs, "bull", D(3), None, "no candles")


@contextmanager
def statements(factory: sessionmaker[Session]) -> Iterator[list[str]]:
    """Every statement sent to the database (each one is a round trip for the nightly job)."""
    seen: list[str] = []

    def spy(_c: object, _cur: object, sql: str, *_a: object) -> None:
        seen.append(sql)

    engine = factory.kw["bind"]
    event.listen(engine, "before_cursor_execute", spy)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", spy)


def test_nightly_fill_does_not_query_per_row(session_factory: sessionmaker[Session]) -> None:
    """The job runs far from the database: with a query per open row it grew past its time
    limit and held back that evening's Telegram messages (30 Dec 2026)."""
    seed_instruments(session_factory)
    days = trading_days(D0, 25)
    with session_factory() as db:
        for token in ("2885", "11536", "3045"):
            candles.save(
                db, token, "1d", [bar(days[0], 100, 101, 99, 100), *path(100, 1, 24, days[1])]
            )
        candles.save(db, "99926012", "1d", path(1000, 1, 25, D0))
        db.commit()
        for d in days[:12]:
            board(db, d, {"2885": 80, "11536": 70, "3045": 60})
            journal.record_board(db, d)
    candles.forget_memory()
    with session_factory() as db, statements(session_factory) as seen:
        assert journal.fill(db) == 36
    assert len(seen) <= 5, seen
    with session_factory() as db:
        rows = db.query(JournalEntry).order_by(JournalEntry.id).all()
        first = rows[0]
        assert (first.r5, first.r10, first.r20, first.status) == (500, 1000, 2000, "open")
        assert first.updated_at is not None and all(e.entry_price for e in rows)
    with session_factory() as db, statements(session_factory) as seen:
        journal.fill(db)  # nothing new: nothing is written
    assert not [q for q in seen if q.startswith("UPDATE")]
