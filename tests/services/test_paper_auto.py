import json

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.strategy.risk import Stop
from backend.db.models import PaperOrder
from backend.services import paper_auto
from backend.services.paper_auto import Signal
from tests.paper.helpers import DAY, D, at
from tests.services.test_paper import FakePrices, db  # noqa: F401 (fixture)

SID = paper_auto.strategies()[0].id


def test_edge_and_leg_pct() -> None:
    assert paper_auto.edge([False, True]) is True
    assert paper_auto.edge([True, True]) is False  # a lasting state, not a new signal
    assert paper_auto.edge([]) is False
    assert paper_auto.leg_pct(Stop(kind="pct", value=5), D(100), D(2)) == D("5.00")
    assert paper_auto.leg_pct(Stop(kind="points", value=3), D(150), D(2)) == D("2.00")
    assert paper_auto.leg_pct(Stop(kind="atr", value=2), D(100), D("2.5")) == D("5.00")
    assert paper_auto.leg_pct(None, D(100), D(2)) is None


def test_settings_are_checked(db: Session) -> None:  # noqa: F811
    with pytest.raises(paper_auto.AutoError, match="at least one"):
        paper_auto.update(
            db, 1, enabled=True, strategy_ids=[], universe="NIFTY50", per_trade=D(50000)
        )
    with pytest.raises(paper_auto.AutoError, match="Not a daily long"):
        paper_auto.update(
            db, 1, enabled=False, strategy_ids=["nope"], universe="NIFTY50", per_trade=D(50000)
        )
    with pytest.raises(paper_auto.AutoError, match="Rs 5,000"):
        paper_auto.update(
            db, 1, enabled=False, strategy_ids=[SID], universe="NIFTY50", per_trade=D(10)
        )
    row = paper_auto.update(
        db, 1, enabled=True, strategy_ids=[SID], universe="WATCHLIST", per_trade=D(20000)
    )
    assert row.enabled and json.loads(row.strategies) == [SID]


def test_run_buys_new_signals_then_kill_switch_cancels(
    db: Session,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paper_auto.update(
        db, 1, enabled=True, strategy_ids=[SID], universe="NIFTY50", per_trade=D(25000)
    )
    prices = FakePrices()
    prices.set("2885", 1000)
    prices.set("11536", 3000)
    monkeypatch.setattr(
        paper_auto,
        "scan",
        lambda *_: [
            Signal("2885", "RELIANCE", "buy", SID, D(1000), D("5"), D("10")),
            Signal("11536", "TCS", "buy", SID, D(30000), None, None),  # one share costs more
        ],
    )
    res = paper_auto.run(db, 1, prices, at(20, 0))  # evening: orders run at the next open
    assert res.buys == [f"RELIANCE x25 ({SID})"] and "TCS" in res.skipped[0]
    o = db.scalars(select(PaperOrder).where(PaperOrder.source == "auto")).one()
    assert (o.status, o.amo, o.qty, o.stop, o.target) == (
        "OPEN",
        True,
        25,
        D("950.00"),
        D("1100.00"),
    )
    assert paper_auto.settings(db, 1).last_run == DAY
    assert paper_auto.kill(db, 1) == 1
    db.refresh(o)
    assert o.status == "CANCELLED" and paper_auto.settings(db, 1).enabled is False
    assert paper_auto.run(db, 1, prices, at(20, 0)).buys == []  # off: nothing happens


def test_a_second_run_never_buys_twice(
    db: Session,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paper_auto.update(
        db, 1, enabled=True, strategy_ids=[SID], universe="NIFTY50", per_trade=D(25000)
    )
    prices = FakePrices()
    prices.set("2885", 1000)
    monkeypatch.setattr(
        paper_auto,
        "scan",
        lambda *_: [Signal("2885", "RELIANCE", "buy", SID, D(1000), None, None)],
    )
    assert paper_auto.run(db, 1, prices, at(20, 0)).buys == [f"RELIANCE x25 ({SID})"]
    assert paper_auto.run(db, 1, prices, at(20, 45)).buys == []  # same session: skipped
    # a run that stopped before saving last_run: the waiting order still blocks a repeat
    paper_auto.settings(db, 1).last_run = None
    db.commit()
    assert paper_auto.run(db, 1, prices, at(21, 0)).buys == []
    assert len(db.scalars(select(PaperOrder).where(PaperOrder.source == "auto")).all()) == 1
