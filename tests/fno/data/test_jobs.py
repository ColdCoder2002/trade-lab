import time
from datetime import date, timedelta

import httpx
import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoSeries
from backend.fno import config
from backend.fno.data import contracts as cx
from backend.fno.data import jobs, store
from backend.fno.data.store import Target
from backend.integrations.angel import AngelClient, AngelError
from tests.conftest import API_KEY, FakeAngel
from tests.fno.helpers import chain, five_min_rows, master_row

TODAY = date(2026, 11, 24)  # a Tuesday expiry day
LAST = date(2026, 11, 23)
NEXT = date(2026, 12, 1)
NIFTY = config.UNDERLYINGS[0].index_token


def angel(fake: FakeAngel) -> AngelClient:
    http = httpx.Client(base_url="https://angel.test", transport=httpx.MockTransport(fake.handler))
    return AngelClient(API_KEY, "jwt", http=http, sleep=lambda _: None)


def far() -> float:
    return time.monotonic() + 600


def seed_contracts(db: Session) -> None:
    rows = [
        master_row("901", "FUT", date(2026, 11, 25)),
        master_row("902", "FUT", date(2026, 12, 30)),
        master_row("903", "FUT", date(2027, 1, 27)),
        *chain(TODAY, range(25000, 27050, 50), 1000),
        *chain(NEXT, range(25000, 27050, 50), 2000),
        *chain(date(2026, 11, 17), range(25000, 25100, 50), 3000),  # expired: dropped
    ]
    saved, dropped = store.replace_contracts(db, cx.from_master(rows, {"NIFTY"}), TODAY)
    assert saved == len(rows) and dropped == 4


def test_sync_backfills_in_chunks_and_resumes(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    days = [date(2026, 1, 5) + timedelta(days=30 * i) for i in range(6)]
    fake_angel.by_series[("777", "ONE_MINUTE")] = [r for d in days for r in five_min_rows(d, 100)]
    t = Target("777", "NSE", "1m", date(2026, 1, 1))
    client = angel(fake_angel)
    with session_factory() as db:
        assert not store.sync(db, client, t, date(2026, 7, 1), time.monotonic() - 1)
        assert db.get(FnoSeries, ("777", "1m")) is None  # nothing asked, nothing saved
        assert store.sync(db, client, t, date(2026, 7, 1), far())
        row = db.get(FnoSeries, ("777", "1m"))
        assert row is not None and row.count == 18 and row.filled_to == date(2026, 7, 1)
        calls = len(fake_angel.calls)
        # next day: only from the last filled day on
        assert store.sync(db, client, t, date(2026, 7, 2), far())
        assert len(fake_angel.calls) == calls + 1
        assert row.oi is None


def test_sync_keeps_progress_when_angel_fails(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    fake_angel.by_series[("777", "FIVE_MINUTE")] = five_min_rows(date(2026, 1, 6), 100)
    client = angel(fake_angel)
    handler = fake_angel.handler
    n = {"calls": 0}

    def flaky(req: httpx.Request) -> httpx.Response:
        n["calls"] += 1
        return handler(req) if n["calls"] <= 1 else httpx.Response(503)

    client = AngelClient(
        API_KEY,
        "jwt",
        http=httpx.Client(base_url="https://angel.test", transport=httpx.MockTransport(flaky)),
        sleep=lambda _: None,
    )
    t = Target("777", "NSE", "5m", date(2026, 1, 1))
    with session_factory() as db, pytest.raises(AngelError):
        store.sync(db, client, t, date(2026, 12, 1), far())
    with session_factory() as db:
        row = db.get(FnoSeries, ("777", "5m"))
        assert row is not None and row.count == 3 and row.filled_to == date(2026, 4, 5)


def test_sync_stores_open_interest(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    fake_angel.by_series[("1", "FIVE_MINUTE")] = five_min_rows(TODAY, 120.5)
    fake_angel.oi[("1", "FIVE_MINUTE")] = [("2026-11-24T09:15:00+05:30", 650_000)]
    with session_factory() as db:
        store.sync(db, angel(fake_angel), Target("1", "NFO", "5m", TODAY, True), TODAY, far())
        assert [b.c for b in store.load(db, "1", "5m")] == [12050] * 3
        (pt,) = store.load_oi(db, "1", "5m")
        assert pt[1] == 650_000


def test_run_records_index_vix_futures_and_options(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = five_min_rows(LAST, 26012.4)
    with session_factory() as db:
        seed_contracts(db)
        res = jobs.run(db, angel(fake_angel), TODAY, LAST, far())
        assert res.done and res.status == "ok" and not res.failed
        got = {(r.token, r.interval) for r in db.query(FnoSeries)}
    index = {(NIFTY, "5m"), (NIFTY, "1m"), (config.VIX_TOKEN, "5m"), (config.VIX_TOKEN, "1d")}
    futures = {(t, i) for t in ("901", "902") for i in ("5m", "1m")}  # near + next only
    options = got - index - futures
    assert index <= got and futures <= got and ("903", "5m") not in got
    # expiry day: today's and next week's ATM +/- 10, CE + PE
    assert len(options) == 2 * 42 and all(i == "5m" for _, i in options)
    with session_factory() as db:
        assert db.get(FnoSeries, ("901", "5m")).oi is not None  # type: ignore[union-attr]
        assert db.get(FnoSeries, (NIFTY, "5m")).oi is None  # type: ignore[union-attr]


def test_run_stops_on_time_budget_and_skips_current(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    with session_factory() as db:
        seed_contracts(db)
        res = jobs.run(db, angel(fake_angel), TODAY, LAST, time.monotonic() - 1)
        assert res.status == "partial" and res.reason == "time_budget" and not res.done
        assert jobs.run(db, angel(fake_angel), TODAY, LAST, far()).done
        calls = len(fake_angel.calls)
        again = jobs.run(db, angel(fake_angel), TODAY, LAST, far())
        assert again.done and again.synced == 0 and again.current > 0
        assert len(fake_angel.calls) == calls


def test_option_strikes_keep_recording_when_nifty_moves(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = five_min_rows(LAST, 26000)
    with session_factory() as db:
        seed_contracts(db)
        before = {t.token for t in jobs.option_targets(db, NEXT - timedelta(days=1), LAST)}
        jobs.run(db, angel(fake_angel), NEXT - timedelta(days=1), LAST, far())
        # Nifty jumps 1,000 points: new ATM strikes are added, the old ones continue
        fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = five_min_rows(
            NEXT - timedelta(days=1), 27000
        )
        store.sync(db, angel(fake_angel), Target(NIFTY, "NSE", "5m", LAST), NEXT, far())
        after = {t.token for t in jobs.option_targets(db, NEXT - timedelta(days=1), LAST)}
        assert before < after


def test_health_reports_series_options_and_chain(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = five_min_rows(LAST, 26012.4)
    with session_factory() as db:
        seed_contracts(db)
        jobs.run(db, angel(fake_angel), TODAY, LAST, far())
        h = jobs.health(db, TODAY, LAST)
    nifty5 = next(s for s in h.series if s.name == "Nifty 50" and s.interval == "5m")
    assert nifty5.last == LAST and not nifty5.stale and nifty5.candles == 3
    assert {"Nifty futures Nov 2026", "Nifty futures Dec 2026"} <= {s.name for s in h.series}
    assert h.options.contracts == 84
    (c,) = h.contracts
    assert c.lot_size == 65 and c.strike_step == 50 and c.futures[0] == date(2026, 11, 25)
    assert c.option_expiries == [TODAY, NEXT]


def test_new_option_strikes_start_a_week_before_the_last_session(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    """Run after midnight: today has no candles yet, so options start from before the last
    close; a week back fills the days of missed runs."""
    fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = five_min_rows(LAST, 26000)
    with session_factory() as db:
        seed_contracts(db)
        store.sync(db, angel(fake_angel), Target(NIFTY, "NSE", "5m", LAST), LAST, far())
        targets = jobs.option_targets(db, TODAY, LAST)
    assert targets and all(t.start == LAST - timedelta(days=7) for t in targets)


def test_expired_session_stops_the_run(
    session_factory: sessionmaker[Session], fake_angel: FakeAngel
) -> None:
    fake_angel.reject_candles = True  # AG8001 = session expired: stops the run
    with session_factory() as db:
        seed_contracts(db)
        res = jobs.run(db, angel(fake_angel), TODAY, LAST, far())
    assert res.status == "skipped" and res.reason == "angel_session_expired"
