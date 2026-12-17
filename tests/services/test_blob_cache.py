from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import DeliverySeries
from backend.services import blob_cache, candles, delivery, instruments, series

AT = datetime(2026, 12, 17, 10, 0, tzinfo=UTC)


@pytest.fixture
def cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv(blob_cache.ENV, str(tmp_path))
    return tmp_path


@pytest.fixture
def blob_reads(session_factory: sessionmaker[Session]) -> Iterator[list[str]]:
    """SQL statements that download a series blob."""
    engine = session_factory.kw["bind"]
    seen: list[str] = []

    def spy(_c: Any, _cur: Any, sql: str, *_a: Any) -> None:
        if "candle_series.data" in sql or "delivery_series.data" in sql:
            seen.append(sql)

    event.listen(engine, "before_cursor_execute", spy)
    yield seen
    event.remove(engine, "before_cursor_execute", spy)


def bars(n: int, start: int = 0) -> list[series.Bar]:
    t0 = int(datetime(2026, 1, 1, 9, 15, tzinfo=UTC).timestamp())
    return [
        series.Bar(t0 + (start + i) * 86400, 10000 + i, 10100 + i, 9900 + i, 10050 + i, 1000 + i)
        for i in range(n)
    ]


def test_off_without_the_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(blob_cache.ENV, raising=False)
    blob_cache.put("candles", ("1", "1d"), AT, b"x")
    assert blob_cache.get("candles", ("1", "1d"), AT) is None


def test_copy_is_valid_only_for_the_same_stamp(cache: Path) -> None:
    blob_cache.put("candles", ("1", "1d"), AT, b"abc\n\x00def")
    assert blob_cache.get("candles", ("1", "1d"), AT) == b"abc\n\x00def"
    # a naive timestamp (SQLite) is the same instant in UTC
    assert blob_cache.get("candles", ("1", "1d"), AT.replace(tzinfo=None)) == b"abc\n\x00def"
    assert blob_cache.get("candles", ("1", "1d"), AT + timedelta(microseconds=1)) is None
    assert blob_cache.get("candles", ("2", "1d"), AT) is None


def test_candles_come_from_disk_until_the_row_changes(
    session_factory: sessionmaker[Session],
    cache: Path,
    blob_reads: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with session_factory() as db:
        candles.save(db, "2885", "1d", bars(5))
        db.commit()
    with session_factory() as db:
        assert candles.load(db, "2885", "1d") == bars(5)
    assert blob_reads == []

    # written somewhere without the copy (the website): the stamp no longer matches
    monkeypatch.delenv(blob_cache.ENV)
    with session_factory() as db:
        candles.save(db, "2885", "1d", bars(6))
        db.commit()
    monkeypatch.setenv(blob_cache.ENV, str(cache))
    with session_factory() as db:
        assert candles.load(db, "2885", "1d") == bars(6)
    assert len(blob_reads) == 1
    with session_factory() as db:
        assert candles.load(db, "2885", "1d") == bars(6)
    assert len(blob_reads) == 1  # copied after that one download


def test_prefetch_downloads_only_changed_series(
    session_factory: sessionmaker[Session],
    cache: Path,
    blob_reads: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with session_factory() as db:
        for token in ("1", "2", "3"):
            candles.save(db, token, "1d", bars(4))
            candles.save(db, token, "15m", bars(3))
        db.commit()
    monkeypatch.delenv(blob_cache.ENV)
    with session_factory() as db:
        candles.save(db, "2", "1d", bars(7))
        db.commit()
    monkeypatch.setenv(blob_cache.ENV, str(cache))

    with session_factory() as db:
        rows = candles.prefetch(db, ["1", "2", "3"])
        assert len(rows) == 6
        assert len(blob_reads) == 1
        assert "IN" in blob_reads[0]
        assert candles.load(db, "2", "1d") == bars(7)
        assert candles.load(db, "3", "15m") == bars(3)
    assert len(blob_reads) == 1


def test_existence_checks_never_download_the_blob(
    session_factory: sessionmaker[Session], blob_reads: list[str]
) -> None:
    with session_factory() as db:
        candles.save(db, "2885", "1h", bars(3))
        db.commit()
    blob_reads.clear()
    with session_factory() as db:
        assert candles.has_series(db, "2885", "1h")
        assert not candles.has_series(db, "2885", "1d")
    assert blob_reads == []


def test_delivery_resend_writes_nothing_and_reads_from_disk(
    session_factory: sessionmaker[Session], cache: Path, blob_reads: list[str]
) -> None:
    p = delivery.Point
    with session_factory() as db:
        instruments.replace_master(
            db, [instruments.MasterItem("380", "BBTC", "The Bombay Burmah", "EQ", "")], {}
        )
    with session_factory() as db:
        assert delivery.save(db, "NSE", {"BBTC": [p(date(2026, 12, 16), 10, 5000)]})[0] == 1
    with session_factory() as db:
        row = db.get(DeliverySeries, ("NSE", "380"))
        assert row is not None
        stamp = row.updated_at
    blob_reads.clear()
    with session_factory() as db:
        # the evening rerun sends the same day again: nothing to write
        assert delivery.save(db, "NSE", {"BBTC": [p(date(2026, 12, 16), 10, 5000)]})[0] == 0
        assert delivery.save(db, "NSE", {"BBTC": [p(date(2026, 12, 17), 20, 6000)]})[0] == 1
    assert blob_reads == []  # both from the disk copy
    with session_factory() as db:
        row = db.get(DeliverySeries, ("NSE", "380"))
        assert row is not None and row.updated_at != stamp
        assert [x.day for x in delivery.load(db, "380")] == [date(2026, 12, 16), date(2026, 12, 17)]


def test_website_polls_read_the_series_once(
    session_factory: sessionmaker[Session],
    blob_reads: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(blob_cache.ENV, raising=False)
    with session_factory() as db:
        candles.save(db, "2885", "15m", bars(5))
        db.commit()
    blob_reads.clear()
    for _ in range(3):  # a chart polling every 30 s
        with session_factory() as db:
            assert candles.load(db, "2885", "15m") == bars(5)
    assert len(blob_reads) == 1
    with session_factory() as db:
        candles.save(db, "2885", "15m", bars(6))
        db.commit()
    with session_factory() as db:
        got = candles.load(db, "2885", "15m")
        assert got == bars(6)
        got.clear()  # a caller changing its list never changes the kept copy
    with session_factory() as db:
        assert candles.load(db, "2885", "15m") == bars(6)
    assert len(blob_reads) == 2


def test_tails_are_read_again_only_after_the_nightly_scan(
    session_factory: sessionmaker[Session],
    blob_reads: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from backend.services import pattern_scan

    monkeypatch.delenv(blob_cache.ENV, raising=False)
    with session_factory() as db:
        for token in ("1", "2"):
            candles.save(db, token, candles.TAIL, bars(80))
        db.commit()
    blob_reads.clear()
    for _ in range(3):  # the live patterns page, every minute
        with session_factory() as db:
            assert pattern_scan.tails(db, ["1", "2", "9"]) == {"1": bars(80), "2": bars(80)}
    assert len(blob_reads) == 1
    with session_factory() as db:
        candles.save(db, "2", candles.TAIL, bars(80, start=1))  # the nightly scan
        db.commit()
    with session_factory() as db:
        assert pattern_scan.tails(db, ["1", "2"])["2"] == bars(80, start=1)
    assert len(blob_reads) == 2 and "IN (?)" in blob_reads[-1]  # only the changed one
