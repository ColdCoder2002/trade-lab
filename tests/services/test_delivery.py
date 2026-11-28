from datetime import date

from sqlalchemy.orm import Session, sessionmaker

from backend.services import delivery, instruments

P = delivery.Point


def setup(factory: sessionmaker[Session]) -> None:
    with factory() as db:
        instruments.replace_master(
            db, [instruments.MasterItem("380", "BBTC", "The Bombay Burmah", "EQ", "")], {}
        )


def test_encode_round_trip_and_size() -> None:
    pts = [
        P(date.fromordinal(738000 + i), 1000 + i * 37, 3000 + (i * 13) % 4000) for i in range(1240)
    ]
    blob = delivery.encode(pts)
    assert delivery.decode(blob) == pts
    assert len(blob) < 12_000  # ~5 years of one stock stays around 10 KB


def test_save_merges_by_day_and_reports_unknown(session_factory: sessionmaker[Session]) -> None:
    setup(session_factory)
    with session_factory() as db:
        n, unknown = delivery.save(
            db,
            "NSE",
            {"BBTC": [P(date(2026, 11, 26), 10, 5000)], "NOSUCH": [P(date(2026, 11, 26), 1, 1)]},
        )
        assert (n, unknown) == (1, ["NOSUCH"])
        # same day again (a re-run) replaces it, a new day is added
        delivery.save(
            db,
            "NSE",
            {"bbtc": [P(date(2026, 11, 26), 12, 5100), P(date(2026, 11, 27), 6215, 3789)]},
        )
        assert delivery.load(db, "380") == [
            P(date(2026, 11, 26), 12, 5100),
            P(date(2026, 11, 27), 6215, 3789),
        ]
        assert delivery.latest_day(db) == date(2026, 11, 27)
        assert delivery.load(db, "999") == []
