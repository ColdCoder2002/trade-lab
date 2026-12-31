"""Live straddle / strangle: a call and a put bought together at 09:20 on the weekly expiry day
and sold together. One watch signal holds both; every price is the two premiums added up. The
exit trails the best combined price (see PairRule), so it needs the options' own prices: the
live watcher streams them and posts the best price it saw.
"""

import json
import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal
from typing import Protocol, cast

from sqlalchemy import CursorResult, select, update
from sqlalchemy.orm import Session

from backend.db.models import FnoWatchSend, FnoWatchSignal, User
from backend.fno import config as fno_config
from backend.fno.backtest.strategy import PairRule, Strategy
from backend.fno.calls import decide
from backend.fno.data import store
from backend.fno.paper import history, orders, service
from backend.fno.paper.orders import OrderError, OrderRequest
from backend.fno.paper.prices import FnoPrices, OptionQuote
from backend.fno.paper.wallet import PAPER
from backend.fno.strategies import ALL, BY_KEY
from backend.paper import clock

log = logging.getLogger("trade_lab.fno_calls")

FIRST, LAST = time(9, 20), time(9, 30)  # 09:20; the next two closes only if it was missed
OPEN = "OPEN"


class Quotes(Protocol):
    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]: ...


@dataclass(frozen=True)
class Seen:
    """What the live watcher saw since its last post."""

    peak: Decimal
    last: Decimal | None = None  # the price that fell to the floor


def side(rule: PairRule) -> str:
    return "SG" if rule.width else "SD"  # strangle | straddle


def rule_of(w: FnoWatchSignal) -> PairRule:
    s = BY_KEY.get(json.loads(w.strategies)[0]["k"])
    return (s.pair if s else None) or PairRule(width=0)


def due(close_ts: int, expiry_day: bool, seen: Mapping[str, int]) -> list[Strategy]:
    """The pairs to buy at this 5-minute close (once a day)."""
    at = datetime.fromtimestamp(close_ts, clock.IST).time()
    if not expiry_day or not FIRST <= at <= LAST:
        return []
    return [s for s in ALL if s.pair is not None and not seen.get(s.key)]


def build(
    db: Session,
    market: Quotes,
    s: Strategy,
    tier: str,
    spot: Decimal,
    expiry: date,
    today: date,
    now: int,
    close_ts: int,
) -> FnoWatchSignal | None:
    """The signal with both options priced; None when either has no price (tried again at the
    next close)."""
    rule = s.pair
    chain = {
        (c.strike, c.kind): c
        for c in store.chain_contracts(db, fno_config.BY_KEY["NIFTY"].key, expiry, today)
        if c.expiry == expiry and c.strike is not None
    }
    atm = decide.atm(spot, [k for k, _ in chain if k is not None])
    if rule is None or atm is None:
        return None
    ce, pe = chain.get((atm + rule.width, "CE")), chain.get((atm - rule.width, "PE"))
    if ce is None or pe is None:
        return None
    q = market.quotes([ce.token, pe.token])
    a, b = q.get(ce.token), q.get(pe.token)
    if a is None or b is None:
        return None
    entry = (a.ask or a.ltp) + (b.ask or b.ltp)
    name = "both at the same strike" if rule.width == 0 else f"each {rule.width} points away"
    return FnoWatchSignal(
        day=today,
        at_ts=close_ts - decide.BAR_S,
        side=side(rule),
        strategies=json.dumps(
            [{"k": s.key, "r": f"Expiry day: a call and a put, {name}", "t": tier}]
        ),
        skipped=False,
        valid_till=now + decide.VALID_S,
        spot=spot,
        stop_level=spot,  # not used: a pair is watched by its own price
        target_level=spot,
        token=ce.token,
        token2=pe.token,
        symbol=ce.symbol,
        strike=atm + rule.width,
        strike2=atm - rule.width,
        expiry=expiry,
        lot_size=ce.lot_size,
        entry=entry,
        max_entry=decide.to_tick(entry * (100 + decide.MAX_ENTRY_PCT) / 100, up=True),
        stop=decide.to_tick(rule.floor(entry, entry)),
        peak=entry,
        status=OPEN,
    )


def open_on(db: Session, day: date) -> list[FnoWatchSignal]:
    q = select(FnoWatchSignal).where(
        FnoWatchSignal.day == day,
        FnoWatchSignal.status == OPEN,
        FnoWatchSignal.token2.is_not(None),
    )
    return list(db.scalars(q.order_by(FnoWatchSignal.id)))


def track(
    market: Quotes,
    rows: list[FnoWatchSignal],
    now: int,
    square_off: int,
    seen: Mapping[int, Seen],
) -> list[FnoWatchSignal]:
    """Move each pair's best price up and close the ones at or under their floor, or all of
    them at 15:15. Returns the closed ones."""
    if not rows:
        return []
    quotes = market.quotes(sorted({t for w in rows for t in (w.token, w.token2) if t}))
    out: list[FnoWatchSignal] = []
    for w in rows:
        a, b = quotes.get(w.token or ""), quotes.get(w.token2 or "")
        if w.entry is None or a is None or b is None:
            continue
        s = seen.get(w.id)
        value = s.last if s is not None and s.last is not None else a.ltp + b.ltp
        w.peak = max(w.peak or w.entry, a.ltp + b.ltp, s.peak if s is not None else w.entry)
        late = now >= square_off
        if not late and value > rule_of(w).floor(w.entry, w.peak):
            continue
        price = (a.bid or a.ltp) + (b.bid or b.ltp)
        w.status = "CLOSE" if late else "TARGET" if price > w.entry else "STOP"
        w.exit_ts, w.exit_price = now, price
        out.append(w)
    return out


# ---------- the paper wallet ----------


def _sell(db: Session, user_id: int, token: str, qty: int, prices: FnoPrices, now: int) -> None:
    orders.exit_position(db, user_id, token, "MIS", prices, now, qty=qty)


def take(
    db: Session,
    user_id: int,
    w: FnoWatchSignal,
    send: FnoWatchSend,
    size: int,
    prices: FnoPrices,
    now: int,
    source: str,
) -> int:
    """Buy both options at market, or neither. Their exit is the pair's own (`sell_closed`),
    so neither gets a stop loss of its own."""
    if w.token is None or w.token2 is None or w.max_entry is None or not w.lot_size:
        raise OrderError("This signal has no option price.")
    if w.status != OPEN:
        raise OrderError("This signal is already closed.")
    tokens = [w.token, w.token2]
    q = prices.quotes(tokens)
    if any(t not in q for t in tokens):
        raise OrderError("No price for these options right now. Try again.")
    price = sum(((q[t].ask or q[t].ltp) for t in tokens), Decimal(0))
    if price > w.max_entry:
        raise OrderError(f"The price ₹{price} is above the max entry ₹{w.max_entry}.")
    acc = service.account(db, user_id)
    book = service.build_book(db, user_id, acc.opening, w.day)
    cash = book.cash - service.blocked(service.live_orders(db, user_id), book) - PAPER.locked
    need = price * size * w.lot_size
    if need > cash:
        raise OrderError(f"Not enough funds: both need ₹{need:,.2f}, available ₹{cash:,.2f}.")

    def buy(token: str) -> int:
        req = OrderRequest(token, "buy", "MIS", "MARKET", size, source=source)
        return orders.place(db, user_id, req, prices, now).id

    first = buy(w.token)
    try:
        second = buy(w.token2)
    except Exception:  # never keep only one of the two
        db.rollback()
        try:
            _sell(db, user_id, w.token, size * w.lot_size, prices, now)
        except OrderError:  # not bought yet
            orders.cancel(db, user_id, first, now)
        raise
    send.order_id, send.order2_id = first, second
    db.commit()
    return first


def _held(db: Session, user_id: int, order_id: int) -> int:
    """How many units of this buy's position are still held."""
    for t in history.trips(service.fills(db, user_id)):
        mine = [f for f in t.trip.fills if f.order_id == order_id]
        if mine:
            return 0 if t.trip.closed else sum(f.qty for f in mine)
    return 0


def sell_closed(
    db: Session,
    day: date,
    now: int,
    square_off: int,
    prices_for: Callable[[User], FnoPrices | None],
) -> int:
    """Sell both options for everyone who bought a pair that has closed, each with their own
    session. One that fails is tried again on the next run; from 15:15 the wallet's own
    square-off sells whatever is left. Returns how many users' pairs were sold."""
    if now >= square_off:
        return 0
    q = (
        select(FnoWatchSignal, FnoWatchSend, User)
        .join(FnoWatchSend, FnoWatchSend.signal_id == FnoWatchSignal.id)
        .join(User, User.id == FnoWatchSend.user_id)
        .where(
            FnoWatchSignal.day == day,
            FnoWatchSignal.token2.is_not(None),
            FnoWatchSignal.status != OPEN,
            FnoWatchSend.order_id.is_not(None),
            FnoWatchSend.sold.is_(False),
        )
    )
    done = 0
    for w, send, user in db.execute(q).all():
        uid, sid = user.id, send.id
        mine = update(FnoWatchSend).where(FnoWatchSend.id == sid)
        try:
            prices = prices_for(user)
            if prices is None:
                continue
            # claimed first: a second run at the same moment never sells it twice
            got = db.execute(mine.where(FnoWatchSend.sold.is_(False)).values(sold=True))
            db.commit()
            if cast(CursorResult[object], got).rowcount == 0:
                continue
            for token, oid in ((w.token, send.order_id), (w.token2, send.order2_id)):
                qty = _held(db, uid, oid) if oid is not None else 0
                if token is not None and qty:
                    _sell(db, uid, token, qty, prices, now)
            done += 1
        except Exception:
            db.rollback()
            db.execute(mine.values(sold=False))
            db.commit()
            log.exception("fno_pair_sell_failed", extra={"user": uid, "send": sid})
    return done


# ---------- messages ----------


def entry_text(label: str, w: FnoWatchSignal, name: str, test: bool) -> str:
    rule = rule_of(w)
    head = "🧪 <b>TEST</b> · " if test else ""
    n = decide.money
    return (
        f"{head}🟣 <b>BUY {label}</b>\n"
        f"Both together ₹{n(w.entry or Decimal(0))} (max ₹{n(w.max_entry or Decimal(0))})\n"
        f"SL ₹{n(w.stop or Decimal(0))} (both down {rule.stop_pct}%)\n"
        f"Once up {rule.arm_pct}%: sold when {rule.give_pct}% of the best profit is gone\n"
        f"Valid till {decide.hm(w.valid_till)}\n"
        f"<i>{name}</i>"
    )


def exit_text(label: str, w: FnoWatchSignal, test: bool) -> str:
    entry, price = w.entry or Decimal(0), w.exit_price or Decimal(0)
    head = {"TARGET": "🎯 Profit booked", "STOP": "🛑 SL hit"}.get(w.status, "⏱ Closed at 15:15")
    r = decide.r_multiple(entry, w.stop or Decimal(0), price)
    n = decide.money
    return (
        f"{'🧪 TEST · ' if test else ''}<b>{head}</b> · {label}\n"
        f"Bought ₹{n(entry)} · sold ₹{n(price)} · {'+' if r > 0 else ''}{r}R"
    )
