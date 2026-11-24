"""Signal Journal: results, mood, recording and own picks."""

from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import BoardDay, BoardRow, Instrument, JournalEntry
from backend.services import candles, journal, series
from tests.conftest import seed_instruments

IST = ZoneInfo("Asia/Kolkata")
D0 = date(2026, 1, 2)  # signal day (Friday)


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


def test_evaluate_bull_target_and_horizons() -> None:
    days = trading_days(D0, 30)
    bars = [bar(days[0], 100, 101, 99, 100), *path(100, 1, 29, days[1])]  # +1 a day
    nifty = [bar(days[0], 1000, 1000, 1000, 1000), *path(1000, 2, 29, days[1])]
    r = journal.evaluate(bars, nifty, "bull", D0, Decimal(5), Decimal(10))
    assert r.entry_day == days[1] and r.entry_price == 10000
    assert r.returns == {5: 500, 10: 1000, 20: 2000}  # close of the k-th day after entry
    assert r.nifty == {5: 100, 10: 200, 20: 400}
    assert r.first_hit == "TARGET" and r.first_hit_day == days[10]  # high 110 on day 10
    assert r.status == "done" and r.max_up == 2000 and r.max_down == -100  # high 120 on day 20


def test_evaluate_waiting_open_bear_and_same_candle() -> None:
    days = trading_days(D0, 8)
    only = [bar(days[0], 100, 100, 100, 100)]
    assert journal.evaluate(only, [], "bull", D0, Decimal(5), Decimal(10)).status == "waiting"
    falling = [bar(days[0], 100, 100, 100, 100), *path(100, -2, 6, days[1])]
    bear = journal.evaluate(falling, [], "bear", D0, Decimal(5), Decimal(10))
    assert bear.status == "open" and bear.returns[5] == -1000 and bear.returns[20] is None
    assert bear.first_hit == "TARGET"  # a fall of 10% is the bear target
    wide = [bar(days[0], 100, 100, 100, 100), bar(days[1], 100, 120, 80, 100)]
    assert journal.evaluate(wide, [], "bull", D0, Decimal(5), Decimal(10)).first_hit == "SL"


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
        assert e.strategies == '["rsi-30-70"]' and e.score_version == 2 and e.status == "waiting"
        assert journal.record_board(db, date(2026, 1, 9)) == 0  # no board that day


def test_fill_and_own_picks(session_factory: sessionmaker[Session]) -> None:
    seed_instruments(session_factory)
    with session_factory() as db:
        days = trading_days(D0, 25)
        candles.save(
            db, "2885", "1d", [bar(days[0], 100, 101, 99, 100), *path(100, 1, 24, days[1])]
        )
        candles.save(db, "99926000", "1d", path(1000, 1, 25, D0))
        db.commit()
        board(db, D0, {"2885": 80})
        journal.record_board(db, D0)
        assert journal.fill(db) == 1
        e = db.query(JournalEntry).one()
        assert e.status == "done" and e.r5 == 500 and e.first_hit == "TARGET" and e.n5 is not None
        assert journal.fill(db) == 0  # finished rows are left alone
        inst = db.query(Instrument).filter_by(symbol="RELIANCE").one()
        mine = journal.add_manual(
            db, 1, inst, "bull", Decimal(3), Decimal(9), " breakout of a base "
        )
        assert (
            mine.day == days[-1]
            and mine.reason == "breakout of a base"
            and mine.status == "waiting"
        )
        with pytest.raises(ValueError):
            journal.add_manual(db, 1, inst, "bull", Decimal(3), Decimal(9), "again")
        tcs = db.query(Instrument).filter_by(symbol="TCS").one()
        with pytest.raises(ValueError):
            journal.add_manual(db, 1, tcs, "bull", Decimal(3), Decimal(9), "no candles")
