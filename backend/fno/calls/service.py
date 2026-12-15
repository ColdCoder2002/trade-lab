"""Live calls: at each 5-minute close the switched-on strategies look at Nifty (the owner's
Angel session); a signal becomes a call (ATM option, entry, stop, target), sent on Telegram to
each user with their own lots. Open calls are watched until Nifty reaches the stop or the
target, or 15:15. One-tap paper trade from a call, and each user's own pause.

`run` is called by the Cloudflare watcher just after every 5-minute close and when a tick
crosses an open call's level; the 1-minute alarm calls it as the backup. The settings row is
locked for the whole run, so two runs never make the same call twice.
"""

import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import date, datetime
from decimal import Decimal
from typing import Protocol, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core import config
from backend.db.models import (
    FnoCall,
    FnoCallAuto,
    FnoCallPause,
    FnoCallSend,
    FnoCallSettings,
    FnoStrategyAlert,
    User,
    utcnow,
)
from backend.fno import config as fno_config
from backend.fno.backtest import store as bt_store
from backend.fno.backtest.strategy import Context, Strategy
from backend.fno.calls import decide
from backend.fno.data import store
from backend.fno.live.chain import near_future
from backend.fno.live.charts import first_day
from backend.fno.paper import history, orders, service
from backend.fno.paper.orders import OrderError, OrderRequest
from backend.fno.paper.prices import FnoPrices, OptionQuote
from backend.fno.paper.types import Opt
from backend.fno.paper.wallet import PAPER
from backend.fno.strategies import ALL, BY_KEY
from backend.integrations import telegram
from backend.paper import clock
from backend.services import alerts, holidays
from backend.services.series import Bar

log = logging.getLogger("trade_lab.fno_calls")

SITE_URL = "https://trade-lab-nse.vercel.app"
NIFTY = fno_config.BY_KEY["NIFTY"]
OPEN = "OPEN"


class Market(Protocol):
    """What a run needs from Angel (the owner's session); faked in tests."""

    def index5(self, a: date, b: date) -> list[Bar]: ...

    def fut5(self, token: str, day: date) -> list[Bar]: ...

    def index1(self, day: date) -> list[Bar]: ...

    def spot_vix(self) -> tuple[Decimal, Decimal | None]: ...  # Nifty now, VIX change %

    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]: ...


# ---------- settings, switches, pauses ----------


def settings(db: Session, lock: bool = False) -> FnoCallSettings:
    q = select(FnoCallSettings).where(FnoCallSettings.id == 1)
    row = db.scalars(q.with_for_update() if lock else q).first()
    if row is None:
        row = FnoCallSettings(id=1, shadow=True, notices="")
        db.add(row)
        db.flush()
    return row


def switched_on(db: Session) -> list[Strategy]:
    on = set(db.scalars(select(FnoStrategyAlert.strategy).where(FnoStrategyAlert.alerts)))
    return [s for s in ALL if s.key in on]


def calling(db: Session, alerting: set[str]) -> list[Strategy]:
    """The strategies that make live calls (owner 2026-12-15): the ones whose current backtest
    passed, plus any the owner switched on. The rest stay on the Strategies page and in Replay."""
    passed = {
        r.strategy
        for r in bt_store.rows(db)
        if r.strategy in BY_KEY
        and r.version == bt_store.version(BY_KEY[r.strategy])
        and json.loads(r.card).get("passed")
    }
    return [st for st in ALL if st.key in passed or st.key in alerting]


def alert_switches(db: Session) -> dict[str, bool]:
    return {r.strategy: r.alerts for r in db.scalars(select(FnoStrategyAlert))}


def set_alert(db: Session, key: str, on: bool) -> None:
    row = db.get(FnoStrategyAlert, key) or FnoStrategyAlert(strategy=key)
    row.alerts, row.updated_at = on, utcnow()
    db.add(row)
    db.commit()


def auto_on(db: Session, user_id: int) -> set[str]:
    """The strategies whose calls the user's paper wallet buys at once."""
    return set(db.scalars(select(FnoCallAuto.strategy).where(FnoCallAuto.user_id == user_id)))


def set_auto(db: Session, user_id: int, key: str, on: bool) -> None:
    row = db.get(FnoCallAuto, (user_id, key))
    if on and row is None:
        db.add(FnoCallAuto(user_id=user_id, strategy=key))
    elif not on and row is not None:
        db.delete(row)
    db.commit()


# A user's own prices for the auto paper trade (their own Angel session), or None.
PricesFor = Callable[[User], FnoPrices | None]


def paused(db: Session, user_id: int, day: date) -> bool:
    row = db.get(FnoCallPause, user_id)
    return row is not None and row.paused_on == day


def set_pause(db: Session, user_id: int, day: date | None) -> None:
    row = db.get(FnoCallPause, user_id) or FnoCallPause(user_id=user_id)
    row.paused_on = day
    db.add(row)
    db.commit()


def open_calls(db: Session) -> list[FnoCall]:
    return list(db.scalars(select(FnoCall).where(FnoCall.status == OPEN).order_by(FnoCall.id)))


def calls_on(db: Session, day: date) -> list[FnoCall]:
    return list(db.scalars(select(FnoCall).where(FnoCall.day == day).order_by(FnoCall.id)))


def recipients(db: Session, shadow: bool) -> list[User]:
    """Shadow mode: the owner only. Otherwise both allowed users."""
    allowed = config.allowed_client_codes()
    owner = config.owner_client_code()
    users = [u for u in db.scalars(select(User).order_by(User.id)) if u.client_code in allowed]
    return [u for u in users if u.client_code == owner] if shadow else users


def owner(db: Session) -> User | None:
    return db.scalar(select(User).where(User.client_code == config.owner_client_code()))


def notice(db: Session, s: FnoCallSettings, kind: str, text: str, today: date) -> None:
    """A trouble message to the owner, at most once per kind and day."""
    day, _, kinds = (s.notices or "").partition(":")
    seen = set(kinds.split(",")) if day == today.isoformat() else set()
    if kind in seen:
        return
    seen.add(kind)
    s.notices = f"{today.isoformat()}:{','.join(sorted(k for k in seen if k))}"[:200]
    o = owner(db)
    link = alerts.link_of(db, o.id) if o else None
    if link is not None and link.chat_id is not None:
        telegram.send_message(link.chat_id, f"⚠️ <b>F&amp;O calls</b>\n{text}")
    log.warning("fno_calls_notice", extra={"kind": kind})


# ---------- one run ----------


@dataclass(frozen=True)
class Watch:
    id: int
    side: str
    stop: Decimal
    target: Decimal


@dataclass
class RunResult:
    active: bool  # anything to do today (a strategy switched on or a call open)
    watch: list[Watch] = field(default_factory=list)
    made: int = 0
    closed: int = 0
    note: str = ""


def _watch(calls: list[FnoCall]) -> list[Watch]:
    return [Watch(c.id, c.side, c.stop_level, c.target_level) for c in calls]


def run(
    db: Session,
    market: Market | None,
    now: int,
    tick: Decimal | None = None,
    backup: bool = False,
    prices_for: PricesFor | None = None,
) -> RunResult:
    today = clock.ist_day(now)
    if not holidays.is_trading_day(today):
        return RunResult(False, note="holiday")
    sess = clock.session(today)
    if now < sess.open or now > sess.close + 300:
        return RunResult(False, note="market closed")
    s = settings(db, lock=True)
    # passed or switched-on strategies make calls (shown in the app); Telegram only for switched-on
    alerting = {st.key for st in switched_on(db)}
    calls = open_calls(db)
    if not ALL and not calls:
        db.commit()
        return RunResult(False, note="no strategies")
    if backup and alerting:
        notice(db, s, "backup", "The live watcher is down; the 1-minute backup is running.", today)
    if market is None:
        stops = "; ".join(f"{c.symbol} SL Nifty {c.stop_level}" for c in calls)
        if not alerting:
            db.commit()
            return RunResult(True, _watch(calls), note="no session")
        notice(
            db,
            s,
            "session",
            "No owner Angel login: calls are paused. "
            + (f"Open call: {stops}." if stops else "Log in to resume."),
            today,
        )
        db.commit()
        return RunResult(True, _watch(calls), note="no session")
    out = RunResult(True)
    try:
        out.closed = _track(db, market, calls, now, tick, sess.square_off)
        if tick is None:
            on = calling(db, alerting)
            out.made = _maybe_call(db, s, market, on, alerting, now, today, prices_for)
    except Exception:
        db.rollback()
        s = settings(db, lock=True)
        stops = "; ".join(f"{c.symbol} SL Nifty {c.stop_level}" for c in open_calls(db))
        if alerting:  # Telegram notices only while some strategy alerts
            notice(
                db,
                s,
                "angel",
                "Angel did not answer: calls are not being checked right now."
                + (f" Open call: {stops}." if stops else ""),
                today,
            )
        db.commit()
        log.exception("fno_calls_run_failed")
        return RunResult(True, _watch(open_calls(db)), note="angel error")
    db.commit()
    out.watch = _watch(open_calls(db))
    return out


def _side(c: FnoCall) -> Opt:
    return cast(Opt, c.side)


def _track(
    db: Session,
    market: Market,
    calls: list[FnoCall],
    now: int,
    tick: Decimal | None,
    square_off: int,
) -> int:
    """Close the calls whose stop or target Nifty reached, or all of them at 15:15."""
    if not calls:
        return 0
    found: dict[int, tuple[Decimal, decide.Exit, int]] = {}
    if tick is not None:
        for c in calls:
            h = decide.hit(_side(c), c.stop_level, c.target_level, tick, tick, tick)
            if h is not None:
                found[c.id] = (h[0], h[1], now)
    else:
        minutes = [b for b in market.index1(clock.ist_day(now)) if b.ts + 60 <= now]
        for c in calls:
            start = c.at_ts + decide.BAR_S  # entry: the close the call came from
            for b in minutes:
                if b.ts < start:
                    continue
                h = decide.hit(
                    _side(c),
                    c.stop_level,
                    c.target_level,
                    Decimal(b.o) / 100,
                    Decimal(b.h) / 100,
                    Decimal(b.low) / 100,
                )
                if h is not None:
                    found[c.id] = (h[0], h[1], b.ts + 60)
                    break
    late = [c for c in calls if c.id not in found] if now >= square_off else []
    if late:
        spot, _ = market.spot_vix()
        for c in late:
            found[c.id] = (spot, "CLOSE", now)
    if not found:
        return 0
    quotes = market.quotes(sorted({c.token for c in calls if c.id in found}))
    for c in calls:
        if c.id not in found:
            continue
        spot, kind, ts = found[c.id]
        q = quotes.get(c.token)
        at_level = spot in (c.stop_level, c.target_level)
        if kind == "STOP" and at_level:
            price = c.stop
        elif kind == "TARGET" and at_level:
            price = c.target
        else:  # 15:15 or a gap past the level: the market price now
            price = (q.bid or q.ltp) if q is not None else c.entry
        c.status, c.exit_ts, c.exit_spot, c.exit_price = kind, ts, spot, price
        c.r = decide.r_multiple(c.entry, c.stop, price)
        _send_exit(db, c)
    db.flush()
    return len(found)


def _send_exit(db: Session, c: FnoCall) -> None:
    text = decide.exit_text(
        c.symbol,
        c.status,
        c.exit_price or c.entry,
        c.exit_spot or c.spot,
        c.r or Decimal(0),
        c.test,
    )
    sends = db.scalars(select(FnoCallSend).where(FnoCallSend.call_id == c.id, FnoCallSend.lots > 0))
    for s in sends:
        if s.chat_id is not None:
            telegram.send_message(
                s.chat_id, text, reply_to=s.message_id, silent=c.status == "CLOSE"
            )


def _bar_due(s: FnoCallSettings, now: int, day: date) -> int | None:
    """The 5-minute close to act on now (epoch s), or None."""
    open_ts = clock.session(day).open
    if now < open_ts + decide.BAR_S:
        return None
    close_ts = open_ts + (now - open_ts) // decide.BAR_S * decide.BAR_S
    if now - close_ts > decide.FRESH_S:
        return None
    if s.last_bar_ts is not None and s.last_bar_ts >= close_ts - decide.BAR_S:
        return None
    return close_ts


def _maybe_call(
    db: Session,
    s: FnoCallSettings,
    market: Market,
    on: list[Strategy],
    alerting: set[str],
    now: int,
    today: date,
    prices_for: PricesFor | None = None,
) -> int:
    close_ts = _bar_due(s, now, today)
    if close_ts is None:
        return 0
    s.last_bar_ts = close_ts - decide.BAR_S
    db.flush()
    if decide.too_late_or_early(close_ts) or now >= clock.session(today).square_off - 15 * 60:
        return 0
    todays = calls_on(db, today)
    if len(todays) >= decide.MAX_CALLS_A_DAY or any(c.status == OPEN for c in todays):
        return 0
    index5 = market.index5(first_day(today, 3), today)
    done = decide.closed(index5, close_ts)
    if not done or done[-1].ts != close_ts - decide.BAR_S:
        if alerting:
            notice(db, s, "stale", "No fresh Nifty candle from Angel: a call was skipped.", today)
        return 0
    fut = near_future(store.contracts(db, NIFTY.key, today), today)
    fut5 = market.fut5(fut.token, today) if fut else []
    spot, vix_pct = market.spot_vix()
    expiries = store.option_expiries(db, NIFTY.key, today)
    if not expiries:
        return 0
    expiry = expiries[0]
    base = decide.context(index5, fut5, today, close_ts, vix_pct, today == expiry, 0)
    if base is None:
        return 0
    # levels are worked out once; each strategy only differs in its own trades today
    ctxs: dict[str, Context] = {
        st.key: replace(base, trades_today=sum(1 for c in todays if c.strategy == st.key))
        for st in on
    }
    picked = decide.pick(on, ctxs)
    if picked is None or not picked.signal.valid_at(spot):
        return 0
    sig = picked.signal
    chain = [
        c
        for c in store.chain_contracts(db, NIFTY.key, expiry, today)
        if c.kind == sig.side and c.strike is not None and c.expiry == expiry
    ]
    strike = decide.atm(spot, [c.strike for c in chain if c.strike is not None])
    contract = next((c for c in chain if c.strike == strike), None)
    if contract is None or strike is None:
        return 0
    q = market.quotes([contract.token]).get(contract.token)
    if q is None:
        return 0
    entry = q.ask or q.ltp
    mid = (q.bid + q.ask) / 2 if q.bid and q.ask else q.ltp
    p = decide.premiums(
        sig.side,
        strike,
        expiry,
        datetime.fromtimestamp(now, clock.IST),
        spot,
        entry,
        mid,
        sig.stop,
        sig.target,
        fno_config.RISK_FREE_RATE,
    )
    if p is None:
        return 0
    lead = picked.strategies[0]
    call = FnoCall(
        day=today,
        strategy=lead.key,
        side=sig.side,
        token=contract.token,
        symbol=contract.symbol,
        strike=strike,
        expiry=expiry,
        lot_size=contract.lot_size,
        reason=sig.reason[:160],
        at_ts=close_ts - decide.BAR_S,
        valid_till=now + decide.VALID_S,
        spot=spot,
        stop_level=sig.stop,
        target_level=sig.target,
        entry=p.entry,
        max_entry=p.max_entry,
        stop=p.stop,
        target=p.target,
        status=OPEN,
        test=s.shadow,
    )
    db.add(call)
    db.flush()
    tg = any(st.key in alerting for st in picked.strategies)
    users = recipients(db, s.shadow)
    for user in users:
        _send_call(db, call, user, now, lead.name, len(picked.strategies) - 1, tg)
    db.commit()  # the call is saved before any auto paper trade (that commits on its own)
    for user in users:
        _auto(db, call, user, now, prices_for)
    log.info("fno_call", extra={"call": call.id, "strategy": lead.key, "side": sig.side})
    return 1


def _auto(db: Session, c: FnoCall, user: User, now: int, prices_for: PricesFor | None) -> None:
    """The user's auto switch for this strategy: buy at once in their paper wallet, with their
    own session. Any problem leaves the call shown for a manual tap."""
    if prices_for is None or c.strategy not in auto_on(db, user.id):
        return
    send = db.scalar(
        select(FnoCallSend).where(FnoCallSend.call_id == c.id, FnoCallSend.user_id == user.id)
    )
    if send is None or send.lots <= 0:
        return
    try:
        prices = prices_for(user)
        if prices is None:
            return
        take(db, user.id, c.id, prices, now, commit=False)
        send.auto = True
        db.commit()
    except Exception:
        db.rollback()
        log.warning("fno_call_auto_failed", extra={"call": c.id, "user": user.id})


def label(c: FnoCall) -> str:
    """NIFTY 23 DEC 24500 CE"""
    return f"NIFTY {c.expiry:%d %b}".upper() + f" {c.strike:.0f} {c.side}"


def _send_call(
    db: Session, c: FnoCall, user: User, now: int, name: str, agree: int, tg: bool
) -> None:
    """Saves the call for the user (shown in the app); Telegram only when `tg`."""
    send = FnoCallSend(call_id=c.id, user_id=user.id, lots=0, skip="")
    db.add(send)
    if paused(db, user.id, c.day):
        send.skip = "paused"
        return
    gate = history.gate(db, user.id, now)
    if gate.blocked:
        send.skip = gate.blocked[:80]
        return
    acc = service.account(db, user.id)
    book = service.build_book(db, user.id, acc.opening, c.day)
    cash = book.cash - service.blocked(service.live_orders(db, user.id), book) - PAPER.locked
    n, why = decide.lots(gate.equity, gate.risk_pct, c.entry, c.stop, c.lot_size, cash)
    if n == 0:
        send.skip = why
        return
    send.lots = n
    if not tg:
        return
    link = alerts.link_of(db, user.id)
    if link is None or link.chat_id is None:
        send.skip = "no Telegram"
        return
    text = decide.call_text(
        decide.CallText(
            label(c),
            cast(Opt, c.side),
            c.entry,
            c.max_entry,
            c.stop,
            c.target,
            c.stop_level,
            c.target_level,
            c.valid_till,
            c.reason,
            name,
            agree,
            n,
            n * c.lot_size,
            c.test,
        )
    )
    buttons: telegram.Keyboard = [
        [("Paper trade", None, f"fc:take:{c.id}"), ("Chart", f"{SITE_URL}/fno")],
        [("Pause today", None, "fc:pause")],
    ]
    send.chat_id = link.chat_id
    send.message_id = telegram.send_message(link.chat_id, text, buttons)


# ---------- one-tap paper trade ----------


def take(
    db: Session, user_id: int, call_id: int, prices: FnoPrices, now: int, commit: bool = True
) -> int:
    """Buy the call's option in the user's paper wallet at market, with the call's stop and
    target; returns the order id. Raises OrderError with a message for the user."""
    c = db.get(FnoCall, call_id)
    send = db.scalar(
        select(FnoCallSend).where(FnoCallSend.call_id == call_id, FnoCallSend.user_id == user_id)
    )
    if c is None or send is None:
        raise OrderError("This call was not sent to you.")
    if send.order_id is not None:
        raise OrderError("You already took this call.")
    if c.status != OPEN:
        raise OrderError("This call is already closed.")
    if now > c.valid_till:
        raise OrderError("This call has expired (valid for 10 minutes).")
    if send.lots <= 0:
        raise OrderError(f"No lots for you on this call: {send.skip or 'not sent'}.")
    q = prices.quotes([c.token]).get(c.token)
    price = (q.ask or q.ltp) if q is not None else None
    if price is None:
        raise OrderError("No price for this option right now. Try again.")
    if price > c.max_entry:
        raise OrderError(f"The price ₹{price} is above the call's max entry ₹{c.max_entry}.")
    req = OrderRequest(
        token=c.token,
        side="buy",
        product="MIS",
        kind="MARKET",
        lots=send.lots,
        target=c.target if c.target > price else None,
        stop=c.stop if c.stop < price else None,
        source="call",
    )
    row = orders.place(db, user_id, req, prices, now)
    send.order_id = row.id
    if commit:
        db.commit()
    return row.id


# ---------- the calls page ----------


@dataclass(frozen=True)
class Score:
    calls: int
    wins: int
    avg_r: Decimal | None
    total_r: Decimal


def score(calls: list[FnoCall]) -> Score:
    done = [c for c in calls if c.status != OPEN and c.r is not None]
    rs = [c.r for c in done if c.r is not None]
    total = sum(rs, Decimal(0))
    return Score(
        len(done),
        sum(1 for r in rs if r > 0),
        (total / len(rs)).quantize(Decimal("0.01")) if rs else None,
        total,
    )


def strategy_name(key: str) -> str:
    s = BY_KEY.get(key)
    return s.name if s else key
