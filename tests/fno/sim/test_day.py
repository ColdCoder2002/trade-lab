"""The packed day: built from stored series only, estimated options from India VIX, levels per
5-minute close, cached in fno_sim_days, and prices that never look past the simulated time."""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoSimDay
from backend.fno.sim import day as sd
from backend.fno.sim.prices import SimPrices
from backend.fno.sim.pricing import premium, spot_at
from backend.services.series import Bar
from tests.fno.sim.helpers import DAY, EXPIRY, NIFTY, PREV, _put, at, minutes, seed


@pytest.fixture
def db(session_factory: sessionmaker[Session]) -> Session:
    sd.clear_memo()
    s = session_factory()
    seed(s)
    return s


def test_days_and_missing_day(db: Session) -> None:
    assert sd.days(db, date(2026, 1, 6)) == [PREV, DAY]
    assert sd.days(db, DAY) == [PREV]  # never today or later
    with pytest.raises(sd.SimDayMissingError, match="No full Nifty session"):
        sd.build(db, date(2025, 12, 31))


def test_days_skip_short_sessions(db: Session) -> None:
    """A Muhurat-style hour (VIX candle, only 60 index minutes) is not offered."""
    short = date(2026, 1, 1)
    from backend.fno import config

    _put(
        db,
        NIFTY,
        "1m",
        "NSE",
        minutes(short, 25900)[:60] + minutes(PREV, 25950) + minutes(DAY, 26000),
    )
    daily = [Bar(at(d, 0, 0), 1000, 1000, 1000, 1000, 0) for d in (short, PREV, DAY)]
    _put(db, config.VIX_TOKEN, "1d", "NSE", daily)
    db.flush()
    sd.clear_memo()
    assert sd.days(db, date(2026, 1, 6)) == [PREV, DAY]


def test_estimated_day_packet(db: Session) -> None:
    p = sd.build(db, DAY)
    assert (p["expiry"], p["lot_size"], p["step"], p["estimated"]) == (
        EXPIRY.isoformat(),
        65,
        50,
        True,
    )
    assert p["source"] == "model"
    assert len(p["minutes"]) == 375 and p["future"] is None
    assert len(p["history"]) == 75  # the session before, 5m
    assert p["iv"][0] == 0.12 and set(p["iv"]) == {0.12}  # India VIX 12 -> 12%
    strikes = sorted({o["strike"] for o in p["options"]})
    lo = min(m[3] for m in p["minutes"]) / 100
    hi = max(m[2] for m in p["minutes"]) / 100
    assert strikes[0] <= lo - 500 and strikes[-1] >= hi + 500 and strikes[1] - strikes[0] == 50
    o = p["options"][0]
    assert o["token"].startswith("S260106") and not o["real"] and o["prev"] > 0
    # levels: one at the open, more as the opening range and the day type form
    assert p["levels"][0]["at"] == p["open_ts"]
    kinds = {lv["kind"] for lv in p["levels"][0]["levels"]}
    assert {"PDH", "PDL", "PDC", "P"} <= kinds and "ORH" not in kinds
    later = {lv["kind"] for lv in p["levels"][-1]["levels"]}
    assert {"ORH", "ORL"} <= later


def test_price_follows_the_minute_path(db: Session) -> None:
    day = sd.SimDay(sd.build(db, DAY))
    o = next(x for x in day.options.values() if x.strike == 26000 and x.opt == "CE")
    ts = at(DAY, 10, 0, 30)
    m = next(x for x in day.minutes if x.ts == at(DAY, 10, 0))
    want = premium(spot_at(m, 30), 26000, EXPIRY, m.ts, 0.12, day.rate, True)
    assert day.price(o.token, ts) == want
    assert day.price("nope", ts) is None


def test_sim_prices_never_see_the_future(db: Session) -> None:
    day = sd.SimDay(sd.build(db, DAY))
    tok = next(t for t, x in day.options.items() if x.strike == 26000 and x.opt == "PE")
    now = at(DAY, 10, 0, 30)
    prices = SimPrices(day, now)
    bars = prices.minutes(tok, at(DAY, 9, 55), at(DAY, 11, 0))
    assert [b.ts for b in bars] == [at(DAY, 9, 55 + i) for i in range(5)]  # up to 09:59 only
    assert bars[-1].end <= now
    q = prices.quotes([tok, "nope"])
    assert list(q) == [tok] and q[tok].bids == () and q[tok].ltp == day.price(tok, now)
    assert prices.spot_close(DAY) is None  # not before the close
    assert SimPrices(day, day.close_ts).spot_close(DAY) == Decimal(str(day.minutes[-1].c))


def test_load_caches_the_packet(db: Session) -> None:
    first = sd.load(db, DAY)
    row = db.get(FnoSimDay, DAY)
    assert row is not None and row.version == sd.VERSION
    sd.clear_memo()
    again = sd.load(db, DAY)
    assert again.payload == first.payload


def test_packed_days_lists_current_packets_only(db: Session) -> None:
    assert sd.packed_days(db, date(2026, 1, 6)) == []
    sd.load(db, DAY)
    db.add(FnoSimDay(day=PREV, version=sd.VERSION - 1, payload=b"old"))
    db.commit()
    assert sd.packed_days(db, date(2026, 1, 6)) == [DAY]
    assert sd.packed_days(db, DAY) == []  # never today or later


def test_load_keeps_every_packet(db: Session) -> None:
    sd.load(db, PREV)
    sd.load(db, DAY)
    assert sd.packed_days(db, date(2026, 1, 6)) == [PREV, DAY]
