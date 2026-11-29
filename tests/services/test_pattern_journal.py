"""Pattern Journal: top pattern signals from the scan, their 4 paper trades worked out nightly."""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.analytics.patterns.edge import edges
from backend.analytics.patterns.journal import work
from backend.db.models import PatternEdge, PatternHit, PatternSignal, PatternTrade
from backend.services import candles, instruments, pattern_journal, series
from backend.services.pattern_edges import bars_of, dumps
from tests.api.test_patterns import history

N = 403  # the zig-zag puts a hammer every 12 candles, at 6, 18, ...; 402 is the last candle


def seed(factory: sessionmaker[Session]) -> list[date]:
    rows = history(N)
    with factory() as db:
        instruments.replace_master(
            db,
            [instruments.MasterItem("2885", "RELIANCE", "Reliance Industries Ltd.", "EQ", "Oil")],
            {"NIFTY500": ["RELIANCE"]},
        )
        candles.save(db, "2885", "1d", rows)
        e = edges(bars_of(rows), [b.ts for b in rows])
        db.add(PatternEdge(token="2885", data=dumps(e), first_ts=0, last_ts=1))  # noqa: S106
        db.commit()
    return [series.ist(b.ts).date() for b in rows]


def hit(day: date, pattern: str = "hammer", side: str = "bull") -> PatternHit:
    tok = "2885"  # instrument token
    return PatternHit(day=day, token=tok, pattern=pattern, side=side, state="confirmed")


def test_four_ways_on_a_past_hammer_and_one_formed_today() -> None:
    rows = history(N)
    b, ts = bars_of(rows), [x.ts for x in rows]
    past = work(b, ts, "hammer", 390)
    # the zig-zag rises after every hammer: bought both ways, the target ways hit their target
    assert past["A1"].status == past["B1"].status == "target"
    assert past["A1"].trade is not None and past["A1"].trade.net_pct > 0
    assert past["B2"].trade is not None and past["B2"].stops  # the stop after each held day
    today = work(b, ts, "hammer", N - 1)
    assert {w.status for w in today.values()} == {"waiting"}  # no candle after it yet


def test_nightly_run_records_top_patterns_and_updates_trades(
    session_factory: sessionmaker[Session],
) -> None:
    days = seed(session_factory)
    with session_factory() as db:
        db.add_all(
            [
                hit(days[390]),
                hit(days[N - 1]),
                hit(days[N - 1], "doji_star"),  # not a top pattern here: no signal
                hit(days[N - 1], "hanging_man", "bear"),  # bearish: never a signal
            ]
        )
        db.commit()
        res = pattern_journal.run(db, None, 50)
        assert len(res.new_signals) == 2 and res.done and res.last_id is not None
        sigs = {s.formed: s for s in db.scalars(select(PatternSignal))}
        old, new = sigs[days[390]], sigs[days[N - 1]]
        assert old.symbol == "RELIANCE" and old.rank in (1, 2) and old.edge_trades >= 30
        trades = {
            t.code: t
            for t in db.scalars(select(PatternTrade).where(PatternTrade.signal_id == old.id))
        }
        assert set(trades) == {"A1", "A2", "B1", "B2"}
        a1 = trades["A1"]
        assert a1.status == "target" and a1.entry_day == days[391] and a1.qty and a1.entry
        assert a1.gross_bp is not None and a1.cost_bp is not None and a1.cost_bp > 0
        assert {
            t.status
            for t in db.scalars(select(PatternTrade).where(PatternTrade.signal_id == new.id))
        } == {"waiting"}
        assert not new.done
        # the first change of every trade is reported (for alerts), each once
        assert {(c.signal_id, c.before) for c in res.changes} == {(old.id, None), (new.id, None)}

        again = pattern_journal.run(db, None, 50)
        assert again.new_signals == [] and again.changes == []  # nothing new, nothing moved
        assert db.query(PatternSignal).count() == 2 and db.query(PatternTrade).count() == 8


def test_a_pattern_that_broke_out_today_formed_the_day_before() -> None:
    assert pattern_journal.formed_day("triggered", date(2026, 11, 30)) == date(2026, 11, 27)
    assert pattern_journal.formed_day("confirmed", date(2026, 11, 27)) == date(2026, 11, 27)
