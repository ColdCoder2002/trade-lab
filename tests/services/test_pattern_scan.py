from datetime import date, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.analytics.patterns.confirm import Values
from backend.analytics.patterns.stats import Hit
from backend.db.models import PatternHit, PatternSignal, PatternWeekHit
from backend.services import backtests, candles, delivery, instruments, pattern_scan, series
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


def test_one_row_per_pattern_when_it_hits_two_days_running(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    # e.g. three black crows completed yesterday (and broken today) and again today
    bars = falling_then(HAMMER, HAMMER)
    last = len(bars) - 1
    hits = [
        Hit("three_black_crows", last - 3, last - 1, "bear"),
        Hit("three_black_crows", last - 2, last, "bear"),
    ]
    monkeypatch.setattr(pattern_scan, "scan", lambda b, start: hits)
    monkeypatch.setattr(pattern_scan, "state", lambda b, h: "triggered")
    assert pattern_scan.find(bars) == [("three_black_crows", "bear", "confirmed")]
    with session_factory() as db:
        pattern_scan.save(db, DAYS[11], "2885", bars)
        db.commit()  # used to fail on the (day, token, pattern) key
        assert len(db.scalars(select(PatternHit)).all()) == 1


def test_saved_hits_carry_checks_from_the_day_the_pattern_formed(
    session_factory: sessionmaker[Session],
) -> None:
    broke = falling_then(HAMMER, (141.0, 145.0, 140.0, 144.0))
    with session_factory() as db:
        pattern_scan.save(db, DAYS[11], "2885", broke, market=[])
        db.commit()
        row = db.get(PatternHit, (DAYS[11], "2885", "hammer"))
        assert row is not None and row.state == "triggered"
        v = Values.loads(row.checks)
        assert v is not None and v.close == HAMMER[3]  # the hammer's day, not the breakout's
        assert v.market is None and v.delivery is None  # no Nifty / delivery data: no data


def test_remeasure_fills_delivery_that_came_after_the_scan(
    session_factory: sessionmaker[Session],
) -> None:
    bars = falling_then(HAMMER)
    day = DAYS[10]
    with session_factory() as db:
        instruments.replace_master(
            db, [instruments.MasterItem("2885", "RELIANCE", "Reliance", "EQ", "")], {}
        )
        candles.save(db, "2885", "1d", bars)
        pattern_scan.save(db, day, "2885", bars, market=[])
        db.commit()
        old = db.get(PatternHit, (day, "2885", "hammer"))
        assert old is not None and _pct(old.checks) is None
        db.add(
            PatternSignal(
                token="2885",  # noqa: S106
                symbol="RELIANCE",
                pattern="hammer",
                formed=day,
                rank=1,
                edge_avg=1,
                edge_trades=9,
                edge_win=60,
                checks=old.checks,
            )
        )
        db.commit()
        # nothing to measure yet: no delivery figure for the day
        assert pattern_scan.remeasure(db, day, None, 40)[0] == 1
        assert _pct(db.get(PatternHit, (day, "2885", "hammer")).checks) is None  # type: ignore[union-attr]

        delivery.save(db, "NSE", {"RELIANCE": [delivery.Point(d, 500, 4200) for d in DAYS[:11]]})
        n, _, done, left = pattern_scan.remeasure(db, day, None, 40)
        assert (n, done, left) == (1, True, 0)
        row = db.get(PatternHit, (day, "2885", "hammer"))
        assert row is not None and _pct(row.checks) == 42.0
        sig = db.scalars(select(PatternSignal)).one()
        assert sig.checks == row.checks
        # filled: a second run has nothing to do
        assert pattern_scan.remeasure(db, day, None, 40) == (0, None, True, 0)


def _pct(checks: str | None) -> float | None:
    v = Values.loads(checks)
    assert v is not None
    return v.delivery_pct


def test_backfill_scans_a_missed_day_from_stored_candles(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(backtests, "MIN_BARS", 10)
    bars = falling_then(HAMMER, (141.0, 145.0, 140.0, 144.0))  # hammer, then the breakout
    with session_factory() as db:
        candles.save(db, "2885", "1d", bars)
        candles.save(db, "11536", "1d", bars[:10])  # no candle on the missed day: skipped
        candles.save(db, "2885", pattern_scan.TAIL, bars[-3:])
        db.commit()
        ticks = iter(range(100))
        n, last, done, left = pattern_scan.backfill(
            db, DAYS[10], ["11536", "2885"], None, 0.5, clock=lambda: float(next(ticks))
        )
        assert (n, last, done, left) == (1, "11536", False, 1)  # out of time after one stock
        assert pattern_scan.backfill(db, DAYS[10], ["11536", "2885"], last, 40) == (
            1,
            "2885",
            True,
            0,
        )
        row = db.get(PatternHit, (DAYS[10], "2885", "hammer"))
        assert row is not None and row.state == "confirmed"  # as it looked that night
        assert db.get(PatternHit, (DAYS[11], "2885", "hammer")) is None
        assert pattern_scan.tails(db, ["2885"])["2885"] == bars[-3:]  # the live tail is kept


def test_weekly_patterns_from_daily_candles(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    days = trading_days(date(2026, 1, 5), 5 * 40)  # 40 Mon-Fri weeks
    bars = [bar(d, 100, 101, 99, 100) for d in days]
    weeks = [d for d in days if d.weekday() == 0]
    last = len(series.weekly(bars)) - 1
    hits = [Hit("hammer", last, last, "bull"), Hit("doji", last - 1, last - 1, "neutral")]
    monkeypatch.setattr(pattern_scan, "scan", lambda b, start: hits)
    monkeypatch.setattr(pattern_scan, "state", lambda b, h: "triggered")
    with session_factory() as db:
        assert pattern_scan.save_week(db, "2885", bars) == 2
        assert pattern_scan.save_week(db, "2885", bars) == 2  # again: replaced, not doubled
        assert pattern_scan.save_week(db, "11536", bars[: 5 * 20]) == 0  # 20 weeks: too short
        db.commit()
        rows = {h.pattern: h for h in db.scalars(select(PatternWeekHit))}
        assert set(rows) == {"hammer", "doji"}
        assert (rows["hammer"].week, rows["hammer"].state, rows["hammer"].formed) == (
            weeks[-1],
            "confirmed",
            weeks[-1],
        )
        assert (rows["doji"].state, rows["doji"].formed) == ("triggered", weeks[-2])
        assert pattern_scan.recent_weeks(db) == [weeks[-1]]
        pattern_scan.purge(db, weeks[-1] + timedelta(days=1))
        assert pattern_scan.recent_weeks(db) == []
