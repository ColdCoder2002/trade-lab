"""Days with an NSE bhavcopy: its expiry and lot size, one volatility curve for the whole chain
(so calls get cheaper and puts dearer strike by strike, even when NSE's open prints are stale),
closing near NSE's closing prices, OI eased from yesterday's to today's."""

import math
from datetime import date
from itertools import pairwise
from typing import Any

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.fno.bhav import store
from backend.fno.pricing import bs
from backend.fno.sim import day as sd
from backend.fno.sim.pricing import years
from tests.fno.sim.helpers import DAY, PREV, at, seed

EXPIRY = date(2026, 1, 8)
STRIKES = range(25700, 26350, 50)
RATE = 0.065


def rec(day: date, opts: list[list[Any]]) -> dict[str, Any]:
    return {"v": 2, "day": day.isoformat(), "expiry": EXPIRY.isoformat(), "lot": 75,
            "fut": [1.0, 1.0, 1.0, 1.0], "opts": opts}  # fmt: skip


def chain(spot: float, ts: int, stale: dict[tuple[int, str], float]) -> list[list[Any]]:
    """A smile-consistent day: closes priced at `spot` at `ts`; opens equal to closes unless
    `stale` says otherwise; high / low 30% around; open interest high out of the money."""
    t = years(EXPIRY, ts)
    out: list[list[Any]] = []
    for k in STRIKES:
        x = math.log(k / spot)
        iv = 0.12 + 0.6 * x * x
        for side in ("C", "P"):
            c = max(round(bs.price(spot, k, t, iv, RATE, side == "C"), 2), 0.05)
            o = stale.get((k, side), c)
            otm = (k >= spot) == (side == "C")
            oi = 1_000_000 if otm else 50_000  # deep in the money: thin
            hi, lo = round(max(o, c) * 1.3, 2), round(min(o, c) * 0.7, 2)
            out.append([k, side, o, hi, lo, c, oi, 10_000])
    return out


@pytest.fixture
def db(session_factory: sessionmaker[Session]) -> Session:
    sd.clear_memo()
    s = session_factory()
    seed(s)
    store.save(s, [
        rec(PREV, chain(25950, at(PREV, 15, 15), {})),
        # a stale first trade: the 25900 call opened at yesterday's price
        rec(DAY, chain(26040, at(DAY, 15, 15), {(25900, "C"): 400.0})),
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
    ce = _opt(p, 26100, "CE")
    assert "hl" not in ce and len(ce["iv"]) == 375 and ce["prev"] > 0
    oi = ce["oi"]
    assert len(oi) == 75 and oi[-1] == 1_000_000 and 990_000 < oi[0] < oi[1]
    far = _opt(p, 25500, "CE")  # not in the file: still on the day's curve
    assert far["iv"] is not None and far.get("oi") is None


def test_the_chain_hangs_together_all_day(db: Session) -> None:
    day = sd.SimDay(sd.build(db, DAY))
    tok = {(o.strike, o.opt): t for t, o in day.options.items()}
    for m in day.minutes[::25]:
        ts = m.ts + 30
        ce = [day.price(tok[(k, "CE")], ts) or 0 for k in STRIKES]
        pe = [day.price(tok[(k, "PE")], ts) or 0 for k in STRIKES]
        assert all(a >= b for a, b in pairwise(ce)), (m.ts, ce)
        assert all(a <= b for a, b in pairwise(pe)), (m.ts, pe)


def test_closes_near_the_nse_closing_prices(db: Session) -> None:
    day = sd.SimDay(sd.build(db, DAY))
    got = store.get(db, DAY)
    assert got is not None
    rows = {(r[0], r[1]): r for r in got["opts"]}
    tail = [m for m in day.minutes if m.ts >= day.close_ts - sd.CLOSE_WINDOW_S]
    for k in (25950, 26000, 26050, 26100):
        for side in ("C", "P"):
            tok = next(t for t, o in day.options.items() if o.strike == k and o.opt == f"{side}E")
            avg = sum(float(day.price(tok, m.ts + 30) or 0) for m in tail) / len(tail)
            real = rows[(k, side)][5]
            assert abs(avg - real) <= max(0.1 * real, 2), (k, side, avg, real)


def test_lot_and_expiry_come_from_the_day_file(db: Session) -> None:
    p = sd.build(db, PREV)  # the stored contracts say lot 65 and another expiry
    assert (p["source"], p["lot_size"], p["expiry"]) == ("bhav", 75, EXPIRY.isoformat())


def test_an_empty_day_file_keeps_yesterdays_curve(db: Session) -> None:
    store.save(db, [rec(DAY, [])])
    p = sd.build(db, DAY)
    assert p["source"] == "bhav" and all(o["iv"] is not None for o in p["options"])
    assert not any(o.get("oi") for o in p["options"])
