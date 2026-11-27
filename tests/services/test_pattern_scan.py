from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import PatternHit
from backend.services import pattern_scan, series
from tests.services.test_journal import bar, trading_days

DAYS = trading_days(date(2026, 1, 1), 14)


def falling_then(*last: tuple[float, float, float, float]) -> list[series.Bar]:
    out = [
        bar(d, 200 - 6 * k, 201 - 6 * k, 193 - 6 * k, 194 - 6 * k) for k, d in enumerate(DAYS[:10])
    ]
    out += [bar(DAYS[10 + k], *c) for k, c in enumerate(last)]
    return out


HAMMER = (140.0, 140.5, 128.0, 140.3)


def test_confirmed_on_the_day_and_triggered_the_day_after() -> None:
    assert ("hammer", "bull", "confirmed") in pattern_scan.find(falling_then(HAMMER))
    broke = pattern_scan.find(falling_then(HAMMER, (141.0, 145.0, 140.0, 144.0)))
    assert ("hammer", "bull", "triggered") in broke
    quiet = pattern_scan.find(falling_then(HAMMER, (139.0, 140.0, 137.0, 138.0)))
    assert not any(p == "hammer" for p, _, _ in quiet)


def test_save_replaces_the_day_and_purge(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        assert pattern_scan.save(db, DAYS[10], "2885", falling_then(HAMMER)) >= 1
        pattern_scan.save(db, DAYS[10], "2885", falling_then(HAMMER))  # run twice: no duplicates
        db.commit()
        rows = db.scalars(select(PatternHit)).all()
        assert (
            len({r.pattern for r in rows}) == len(rows) and pattern_scan.latest_day(db) == DAYS[10]
        )
        pattern_scan.purge(db, DAYS[11])
        assert db.scalars(select(PatternHit)).all() == []
