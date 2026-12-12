"""Days with an NSE bhavcopy: its expiry and lot size, each strike opening and closing at the
real prices and kept inside the real high / low, OI eased from yesterday's to today's."""

from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.fno.bhav import store
from backend.fno.sim import day as sd
from tests.fno.sim.helpers import DAY, PREV, seed

EXPIRY = date(2026, 1, 8)


def rec(day: date, opts: list[list[object]]) -> dict[str, object]:
    return {"v": 1, "day": day.isoformat(), "expiry": EXPIRY.isoformat(), "lot": 75,
            "fut": [1.0, 1.0, 1.0, 1.0], "opts": opts}  # fmt: skip


@pytest.fixture
def db(session_factory: sessionmaker[Session]) -> Session:
    sd.clear_memo()
    s = session_factory()
    seed(s)
    store.save(s, [
        rec(PREV, [[26000, "C", 150, 170, 140, 160, 800_000, 0]]),
        rec(DAY, [
            [26000, "C", 150, 210, 110, 170, 1_000_000, 200_000],
            [26000, "P", 140, 180, 90, 100, 800_000, -100_000],
            [26050, "C", 0, 0, 0, 0, 0, 0],  # did not trade
        ]),
    ])  # fmt: skip
    return s


def _opt(p: dict[str, Any], strike: int, opt: str) -> dict[str, Any]:
    return next(o for o in p["options"] if o["strike"] == strike and o["opt"] == opt)


def test_store_first_and_before(db: Session) -> None:
    assert store.first(db) == PREV and store.stored(db, PREV, DAY) == [PREV, DAY]
    before = store.before(db, DAY)
    assert before is not None and before["day"] == PREV.isoformat()


def test_bhav_day_packet(db: Session) -> None:
    p = sd.build(db, DAY)
    assert (p["expiry"], p["lot_size"], p["step"], p["source"]) == (
        EXPIRY.isoformat(), 75, 50, "bhav",
    )  # fmt: skip
    ce = _opt(p, 26000, "CE")
    assert ce["hl"] == [11000, 21000] and ce["prev"] == 16000  # yesterday's real close
    assert len(ce["iv"]) == 375
    oi = ce["oi"]
    assert isinstance(oi, list) and len(oi) == 75 and oi[-1] == 1_000_000
    assert 800_000 < oi[0] < oi[1] < 1_000_000  # yesterday's 800k eased to today's 1M
    quiet = _opt(p, 26050, "CE")
    assert quiet["iv"] is None and "hl" not in quiet  # estimated from India VIX


def test_opens_and_closes_at_the_real_prices_inside_the_range(db: Session) -> None:
    day = sd.SimDay(sd.build(db, DAY))
    for strike, opt, o, c in ((26000, "CE", "150", "170"), (26000, "PE", "140", "100")):
        tok = next(t for t, x in day.options.items() if x.strike == strike and x.opt == opt)
        assert abs(day.price(tok, day.open_ts) - Decimal(o)) <= Decimal("0.05")  # type: ignore[operator]
        assert abs(day.price(tok, day.close_ts) - Decimal(c)) <= Decimal("0.05")  # type: ignore[operator]
        bars = day.minute_bars(tok, day.open_ts - 60, day.close_ts)
        assert len(bars) == 375
        lo, hi = (Decimal("110"), Decimal("210")) if opt == "CE" else (Decimal(90), Decimal(180))
        assert all(lo <= b.low and b.high <= hi for b in bars)


def test_lot_and_expiry_come_from_the_day_file(db: Session) -> None:
    p = sd.build(db, PREV)  # the stored contracts say lot 65 and another expiry
    assert (p["source"], p["lot_size"], p["expiry"]) == ("bhav", 75, EXPIRY.isoformat())
