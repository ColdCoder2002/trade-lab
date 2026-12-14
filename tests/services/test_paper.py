"""Paper trading service: hand-checked wallet, catch-up replay, checks, isolation, reset."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import Instrument, PaperFill, PaperOrder, User
from backend.paper import clock
from backend.paper.types import Px
from backend.services import instruments, mtf, paper, paper_orders, paper_view
from backend.services.paper_orders import Changes, OrderError, OrderRequest
from backend.services.paper_prices import LiveQuote
from tests.conftest import seed_instruments
from tests.paper.helpers import DAY, D, at, bar

NEXT = date(2026, 1, 6)


@dataclass
class FakePrices:
    quote: dict[str, LiveQuote] = field(default_factory=dict)
    bars: dict[str, list[Px]] = field(default_factory=dict)
    minute_calls: int = 0

    def set(
        self,
        token: str,
        ltp: float,
        bid: float | None = None,
        ask: float | None = None,
        prev: float = 100,
    ) -> None:
        self.quote[token] = LiveQuote(
            D(str(ltp)), D(str(prev)), D(str(bid)) if bid else None, D(str(ask)) if ask else None
        )

    def quotes(self, tokens: list[str]) -> dict[str, LiveQuote]:
        return {t: self.quote[t] for t in tokens if t in self.quote}

    def minutes(self, token: str, start: int, end: int) -> list[Px]:
        self.minute_calls += 1
        return [b for b in self.bars.get(token, []) if b.end > start and b.end <= end]


@pytest.fixture
def db(session_factory: sessionmaker[Session]) -> Session:
    seed_instruments(session_factory)
    s = session_factory()
    s.add_all([User(id=1, client_code="OWNER1"), User(id=2, client_code="FRIEND2")])
    s.commit()
    return s


def rel(db: Session) -> Instrument:
    inst = instruments.by_symbol(db, "RELIANCE")
    assert inst is not None
    return inst


def req(**kw: object) -> OrderRequest:
    base: dict[str, object] = {"side": "buy", "product": "CNC", "kind": "MARKET", "qty": 100}
    base.update(kw)
    for k in ("price", "trigger", "target", "stop"):
        if isinstance(base.get(k), (int, float)):
            base[k] = D(str(base[k]))
    return OrderRequest(**base)  # type: ignore[arg-type]


def funds(db: Session, user_id: int, prices: FakePrices, now: int) -> paper_view.FundsOut:
    r = paper.sync(db, user_id, prices, now)
    return paper_view.snapshot(db, user_id, r.quotes, r.fills, clock.ist_day(now), now, True).funds


def test_hand_checked_delivery_round_trip(db: Session) -> None:
    """Same trade as the backtest hand-check: Angel One charges 24.17 (buy) + 47.98 (sell)."""
    prices = FakePrices()
    prices.set("2885", 100, bid=99.95, ask=100)
    buy = paper_orders.place(db, 1, rel(db), req(), prices, at(10, 0))
    assert buy.status == "FILLED" and buy.fill_price == D(100)
    prices.set("2885", 110, bid=110, ask=110.05)
    held = funds(db, 1, prices, at(9, 50, NEXT))
    assert (held.invested, held.current) == ("10000.00", "11000.00")
    sell = paper_orders.place(db, 1, rel(db), req(side="sell"), prices, at(10, 0, NEXT))
    assert sell.fill_price == D(110)
    charges = [f.charges for f in db.scalars(select(PaperFill).order_by(PaperFill.id))]
    assert charges == [D("24.17"), D("47.98")]
    f = funds(db, 1, prices, at(10, 1, NEXT))
    assert f.realized == "1000.00" and f.charges == "72.15"
    assert f.cash == "1000927.85" and f.equity == "1000927.85"


def test_gap_is_replayed_from_minute_candles_then_squared_off(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100)
    o = paper_orders.place(
        db, 1, rel(db), req(product="MIS", kind="LIMIT", price=98, qty=10), prices, at(10, 0)
    )
    assert o.status == "OPEN"
    prices.bars["2885"] = [bar(11, 0, 99, 99.5, 97.5, 98.2), bar(15, 15, 101, 101.5, 100.5, 101)]
    prices.set("2885", 101.2)
    r = paper.sync(db, 1, prices, at(15, 40))
    assert r.replayed and prices.minute_calls == 1
    rows = {x.role: x for x in db.scalars(select(PaperOrder).where(PaperOrder.user_id == 1))}
    assert rows["ENTRY"].fill_price == D(98)
    assert rows["SQUAREOFF"].fill_price == D("100.95")  # 101 less 0.05% slippage
    f = funds(db, 1, prices, at(15, 41))
    assert f.intraday_margin == "0.00"
    assert f.realized == "29.50"


def test_live_checks_close_together_do_not_fetch_candles(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100)
    paper_orders.place(db, 1, rel(db), req(kind="LIMIT", price=90), prices, at(10, 0))
    paper.sync(db, 1, prices, at(10, 0) + 3)
    paper.sync(db, 1, prices, at(10, 0) + 6)
    assert prices.minute_calls == 0


def test_bracket_legs_and_exit_position(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100, ask=100, bid=99.9)
    entry = paper_orders.place(
        db, 1, rel(db), req(product="MIS", qty=10, target=110, stop=95), prices, at(10, 0)
    )
    legs = list(db.scalars(select(PaperOrder).where(PaperOrder.parent_id == entry.id)))
    assert sorted(x.role for x in legs) == ["STOP", "TARGET"] and all(
        x.status == "OPEN" for x in legs
    )
    paper_orders.exit_position(db, 1, rel(db), "MIS", prices, at(10, 5))
    db.expire_all()
    assert all(
        x.status == "CANCELLED"
        for x in db.scalars(select(PaperOrder).where(PaperOrder.parent_id == entry.id))
    )
    assert paper.build_book(db, 1, D(0), DAY).qty("2885", "MIS") == 0


def test_checks(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100)
    inst = rel(db)
    cases = [
        (req(kind="SLM", trigger=99), at(10, 0), "above the last price"),
        (req(side="sell"), at(10, 0), "at most 0 shares"),
        (req(product="MIS"), at(15, 20), "close at 15:15"),
        (req(qty=20000), at(10, 0), "Not enough funds"),
        (req(target=99), at(10, 0), "Target must be above"),
    ]
    for r, now, text in cases:
        with pytest.raises(OrderError, match=text):
            paper_orders.place(db, 1, inst, r, prices, now)
    nifty = instruments.by_symbol(db, "NIFTY50")
    assert nifty is not None
    with pytest.raises(OrderError, match="Only stocks"):
        paper_orders.place(db, 1, nifty, req(), prices, at(10, 0))


def test_after_market_order_and_modify_then_fill(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100)
    o = paper_orders.place(db, 1, rel(db), req(kind="LIMIT", price=95), prices, at(20, 0))
    assert o.amo and o.valid_day == NEXT and o.status == "OPEN"
    prices.set("2885", 97, ask=97)
    o = paper_orders.modify(db, 1, o.id, Changes(price=D(98)), rel(db), prices, at(9, 20, NEXT))
    assert o.status == "FILLED" and o.fill_price == D(97)


def test_modify_a_limit_order_to_market_fills_it(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100, ask=100.2)
    o = paper_orders.place(db, 1, rel(db), req(kind="LIMIT", price=95, qty=20), prices, at(10, 0))
    assert o.status == "OPEN"
    o = paper_orders.modify(db, 1, o.id, Changes(kind="MARKET"), rel(db), prices, at(10, 1))
    assert (o.kind, o.price, o.status, o.fill_price) == ("MARKET", None, "FILLED", D("100.2"))


def test_a_bracket_leg_keeps_its_type(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100, ask=100)
    paper_orders.place(db, 1, rel(db), req(qty=1, stop=90), prices, at(10, 0))
    leg = db.scalars(select(PaperOrder).where(PaperOrder.role == "STOP")).one()
    with pytest.raises(OrderError, match="keeps its order type"):
        paper_orders.modify(db, 1, leg.id, Changes(kind="MARKET"), rel(db), prices, at(10, 1))


def test_users_are_isolated_and_reset_clears(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100)
    o = paper_orders.place(db, 1, rel(db), req(kind="LIMIT", price=90), prices, at(10, 0))
    with pytest.raises(LookupError):
        paper_orders.cancel(db, 2, o.id)
    snap = paper_view.snapshot(db, 2, {}, [], DAY, at(10, 1), True)
    assert snap.orders == [] and snap.funds.available == "1000000.00"
    assert paper_view.snapshot(db, 1, {}, [], DAY, at(10, 1), True).funds.blocked == "9000.00"
    paper.reset(db, 1)
    assert db.scalars(select(PaperOrder).where(PaperOrder.user_id == 1)).first() is None
    assert paper.account(db, 1).resets == 1


def test_cancel_only_pending(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100, ask=100)
    o = paper_orders.place(db, 1, rel(db), req(qty=1), prices, at(10, 0))
    with pytest.raises(OrderError):
        paper_orders.cancel(db, 1, o.id)
    assert Decimal(funds(db, 1, prices, at(10, 1)).delivery_value) == D(100)


def mtf_list(db: Session, **margins: str) -> None:
    """MTF-eligible stocks as the daily NSE job would send them (symbol -> margin %)."""
    mtf.replace(db, DAY, {s: D(m) for s, m in margins.items()})


def test_mtf_pledge_fee_and_forced_exit_on_margin_shortfall(db: Session) -> None:
    mtf_list(db, RELIANCE="13.07")  # 100 / 13.07 = 7.6x, capped at 4x
    prices = FakePrices()
    prices.set("2885", 100, bid=100, ask=100)
    buy = paper_orders.place(db, 1, rel(db), req(product="MTF", qty=39000), prices, at(10, 0))
    assert buy.status == "FILLED"
    fill = db.scalars(select(PaperFill)).one()
    cnc = paper.paper_charges(
        paper.profile(db, paper.account(db, 1)), "CNC", "buy", 39000, D(100), DAY
    )
    assert fill.charges == cnc.total + D("23.60")  # pledge Rs 20 + 18% GST
    f = funds(db, 1, prices, at(10, 0))
    assert (f.mtf_margin, f.mtf_funded) == ("975000.00", "2925000.00")

    # A 10% fall: Rs 35.1L of shares need Rs 8.775L own money but only Rs 5.85L is left, and
    # the free cash (about Rs 21k) can't cover the 2.925L shortfall: everything is sold.
    prices.set("2885", 90, bid=90, ask=90)
    r = paper.sync(db, 1, prices, at(10, 1))
    snap = paper_view.snapshot(db, 1, r.quotes, r.fills, DAY, at(10, 1), True)
    forced = [o for o in snap.orders if o.role == "EXIT" and o.status == "OPEN"]
    assert [(o.product, o.qty, o.reason) for o in forced] == [
        ("MTF", 39000, "Forced exit: MTF margin shortfall")
    ]
    paper.sync(db, 1, prices, at(10, 2))
    assert paper.build_book(db, 1, D(1000000), DAY).qty("2885", "MTF") == 0


def test_mtf_holding_shows_own_money_funding_and_interest(db: Session) -> None:
    mtf_list(db, RELIANCE="13.07")
    prices = FakePrices()
    prices.set("2885", 100, bid=100, ask=100)
    paper_orders.place(db, 1, rel(db), req(product="MTF", qty=100), prices, at(10, 0))
    later = date(2026, 1, 15)
    prices.set("2885", 110, prev=108)
    r = paper.sync(db, 1, prices, at(10, 0, later))
    snap = paper_view.snapshot(db, 1, r.quotes, r.fills, later, at(10, 0, later), True)
    m = snap.mtf[0]
    assert (m.qty, m.own, m.funded, m.interest, m.days) == (100, "2500.00", "7500.00", "30.75", 10)
    assert (m.symbol, m.token) == ("RELIANCE", "2885")  # the browser moves the row with live ticks
    assert (m.value, m.pnl, m.pnl_pct, m.day_change) == ("11000.00", "969.25", "38.77", "200.00")
    assert snap.positions == [] and snap.holdings == []
    # invested = own money in MTF; current = that plus the P&L after interest
    assert (snap.funds.invested, snap.funds.current) == ("2500.00", "3469.25")


def test_mtf_only_for_listed_stocks_with_their_own_leverage(db: Session) -> None:
    prices = FakePrices()
    prices.set("2885", 100, bid=100, ask=100)
    prices.set("11536", 100, bid=100, ask=100)
    mtf_list(db, RELIANCE="35.73")  # TCS not on the list today
    tcs = instruments.by_symbol(db, "TCS")
    assert tcs is not None
    with pytest.raises(OrderError, match="TCS is not available for MTF"):
        paper_orders.preview(db, 1, tcs, req(product="MTF"), prices, at(10, 0))
    pv = paper_orders.preview(db, 1, rel(db), req(product="MTF"), prices, at(10, 0))
    # 100 / 35.73 = 2.80x: Rs 10,000 of shares needs Rs 3,573 of your own money.
    assert pv.margin == D("3573.00") and pv.leverage.quantize(D("0.01")) == D("2.80")
    paper_orders.place(db, 1, rel(db), req(product="MTF"), prices, at(10, 0))
    r = paper.sync(db, 1, prices, at(10, 1))
    m = paper_view.snapshot(db, 1, r.quotes, r.fills, DAY, at(10, 1), True).mtf[0]
    assert (m.own, m.funded, m.leverage) == ("3573.00", "6427.00", "2.80")
    # Selling MTF shares you hold is always allowed, even if the stock leaves the list.
    mtf_list(db)
    out = paper_orders.place(db, 1, rel(db), req(product="MTF", side="sell"), prices, at(10, 2))
    assert out.status == "FILLED"


def test_board_buys_have_guard_rails(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.reference import paper as rules

    monkeypatch.setattr(rules, "GUARD_MAX_OPEN", 2)
    prices = FakePrices()
    for tok in ("2885", "11536", "3045"):
        prices.set(tok, 100, bid=100, ask=100)
    sym = {s: instruments.by_symbol(db, s) for s in ("RELIANCE", "TCS", "SBIN")}
    board = req(source="board", qty=1)
    paper_orders.place(db, 1, sym["RELIANCE"], board, prices, at(10, 0))  # type: ignore[arg-type]
    with pytest.raises(OrderError, match="already hold RELIANCE"):
        paper_orders.place(db, 1, sym["RELIANCE"], board, prices, at(10, 1))  # type: ignore[arg-type]
    # A manual buy of the same stock is fine: guard rails are for signal buys only.
    paper_orders.place(db, 1, sym["RELIANCE"], req(qty=1), prices, at(10, 1))  # type: ignore[arg-type]
    paper_orders.place(db, 1, sym["TCS"], board, prices, at(10, 2))  # type: ignore[arg-type]
    with pytest.raises(OrderError, match="At most 2 stocks open"):
        paper_orders.place(db, 1, sym["SBIN"], board, prices, at(10, 3))  # type: ignore[arg-type]
    monkeypatch.setattr(rules, "GUARD_MAX_OPEN", 10)
    monkeypatch.setattr(rules, "GUARD_MAX_PER_SECTOR", 1)
    sbin = sym["SBIN"]
    assert sbin is not None
    sbin.industry = "Oil Gas"
    db.commit()
    with pytest.raises(OrderError, match="Already 1 open in Oil Gas"):
        paper_orders.place(db, 1, sbin, board, prices, at(10, 4))
    with pytest.raises(OrderError, match="signal was not found"):
        paper_orders.place(db, 1, sbin, req(journal_entry_id=999), prices, at(10, 4))


def test_retention_drops_old_cancelled_orders_and_book_reconciles(db: Session) -> None:
    from datetime import UTC, datetime, timedelta

    prices = FakePrices()
    prices.set("2885", 100, bid=100, ask=100)
    paper_orders.place(db, 1, rel(db), req(qty=5), prices, at(10, 0))
    o = paper_orders.place(db, 1, rel(db), req(kind="LIMIT", price=90, qty=5), prices, at(10, 0))
    paper_orders.cancel(db, 1, o.id)
    o.updated_at = datetime.now(UTC) - timedelta(days=120)
    db.commit()
    assert paper.purge_orders(db, datetime.now(UTC).date()) == 1
    assert db.get(PaperOrder, o.id) is None
    assert len(paper.fills(db, 1)) == 1  # fills are kept
    assert paper.reconcile_check(db, 1, DAY) == []
