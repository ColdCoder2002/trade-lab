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
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, replace
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Protocol, cast

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.core import config
from backend.db.models import (
    FnoCall,
    FnoCallAuto,
    FnoCallPause,
    FnoCallSend,
    FnoCallSettings,
    FnoStrategyAlert,
    FnoTestOff,
    FnoWatchSend,
    FnoWatchSignal,
    User,
    utcnow,
)
from backend.fno import config as fno_config
from backend.fno.backtest import store as bt_store
from backend.fno.backtest.engine import LIVE_LOTS
from backend.fno.backtest.report import Tier, tier
from backend.fno.backtest.strategy import Context, Strategy
from backend.fno.calls import decide, pairs
from backend.fno.data import store
from backend.fno.data.contracts import Contract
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
SMALL_LOTS = LIVE_LOTS  # the size of every card's result, a one-tap buy and an auto buy
AUTO_NOTE = "auto: "  # in a send's `skip`: why the auto buy did not go through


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


def calling(
    db: Session, alerting: set[str], cards: dict[str, dict[str, object]] | None = None
) -> list[Strategy]:
    """The strategies that make live calls (owner 2026-12-15): the ones whose current backtest
    passed, plus any the owner switched on. The rest show as watch signals only."""
    if cards is None:
        cards = bt_store.current_cards(db, BY_KEY)
    passed = {k for k, c in cards.items() if c.get("passed")}
    return [st for st in ALL if st.key in passed or st.key in alerting]


def tiers(cards: dict[str, dict[str, object]], alerting: set[str]) -> dict[str, Tier]:
    """Each strategy's trust tier (leaderboard rule) for the watch signals."""
    return {st.key: tier(cards.get(st.key), st.key in alerting) for st in ALL}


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


def testing_off(db: Session, user_id: int) -> set[str]:
    """The strategies whose signals the user hid from the Calls page."""
    return set(db.scalars(select(FnoTestOff.strategy).where(FnoTestOff.user_id == user_id)))


def set_testing(db: Session, user_id: int, keys: list[str], on: bool) -> set[str]:
    """Show (on) or hide these strategies' signals for the user; returns the hidden ones."""
    off = testing_off(db, user_id)
    if on:
        db.execute(
            delete(FnoTestOff).where(FnoTestOff.user_id == user_id, FnoTestOff.strategy.in_(keys))
        )
        off -= set(keys)
    else:
        db.add_all(FnoTestOff(user_id=user_id, strategy=k) for k in keys if k not in off)
        off |= set(keys)
    db.commit()
    return off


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
    """Who gets Telegram. Shadow mode: the owner only. Otherwise both allowed users."""
    allowed = config.allowed_client_codes()
    owner = config.owner_client_code()
    users = [u for u in db.scalars(select(User).order_by(User.id)) if u.client_code in allowed]
    return [u for u in users if u.client_code == owner] if shadow else users


def audience(db: Session) -> list[User]:
    """Who sees calls and signals in the app: every allowed user, shadow mode or not (shadow
    mode only keeps Telegram to the owner)."""
    return recipients(db, shadow=False)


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
    kind: Literal["call", "watch"]  # ids of calls and watch signals overlap
    id: int
    side: str
    stop: Decimal
    target: Decimal


@dataclass
class RunResult:
    active: bool  # anything to do today
    watch: list[Watch] = field(default_factory=list)
    made: int = 0
    closed: int = 0
    note: str = ""
    pairs: list[FnoWatchSignal] = field(default_factory=list)  # open straddles / strangles


def _watch(db: Session, day: date) -> list[Watch]:
    """The levels the live watcher compares each Nifty tick with: open calls and the running
    watch signals."""
    rows: list[FnoCall | FnoWatchSignal] = [*open_calls(db), *open_watch(db, day)]
    return [
        Watch(
            "call" if isinstance(x, FnoCall) else "watch",
            x.id,
            x.side,
            x.stop_level,
            x.target_level,
        )
        for x in rows
    ]


def run(
    db: Session,
    market: Market | None,
    now: int,
    tick: Decimal | None = None,
    backup: bool = False,
    prices_for: PricesFor | None = None,
    seen: Mapping[int, pairs.Seen] | None = None,
) -> RunResult:
    """`seen`: the open pairs' best prices from the live watcher."""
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
            return RunResult(
                True, _watch(db, today), note="no session", pairs=pairs.open_on(db, today)
            )
        notice(
            db,
            s,
            "session",
            "No owner Angel login: calls are paused. "
            + (f"Open call: {stops}." if stops else "Log in to resume."),
            today,
        )
        db.commit()
        return RunResult(True, _watch(db, today), note="no session", pairs=pairs.open_on(db, today))
    out = RunResult(True)
    try:
        out.closed = _track(db, market, calls, now, tick, sess.square_off, open_watch(db, today))
        if tick is None:  # a Nifty tick says nothing about a pair's own price
            both = pairs.open_on(db, today)
            for w in pairs.track(market, both, now, sess.square_off, seen or {}):
                _tell_pair(db, s, w, alerting, pairs.exit_text(label(w), w, s.shadow))
            db.flush()
        if tick is None:
            cards = bt_store.current_cards(db, BY_KEY)  # the cards only, never the trades
            on = calling(db, alerting, cards)
            out.made = _maybe_call(
                db, s, market, on, alerting, now, today, prices_for, tiers(cards, alerting)
            )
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
        return RunResult(
            True, _watch(db, today), note="angel error", pairs=pairs.open_on(db, today)
        )
    db.commit()
    if prices_for is not None:
        pairs.sell_closed(db, today, now, sess.square_off, prices_for)
    out.watch = _watch(db, today)
    out.pairs = pairs.open_on(db, today)
    return out


def _side(c: "FnoCall | FnoWatchSignal") -> Opt:
    return cast(Opt, c.side)


def open_watch(db: Session, day: date) -> list[FnoWatchSignal]:
    """Today's priced watch signals still running (as if bought at their entry); signals
    against the trend or folded into a call are not tracked."""
    q = select(FnoWatchSignal).where(
        FnoWatchSignal.day == day,
        FnoWatchSignal.status == OPEN,
        FnoWatchSignal.skipped.is_(False),
        FnoWatchSignal.call_id.is_(None),
        FnoWatchSignal.token.is_not(None),
        FnoWatchSignal.token2.is_(None),  # a pair is watched by its own price
    )
    return list(db.scalars(q))


Tracked = FnoCall | FnoWatchSignal


def _track(
    db: Session,
    market: Market,
    calls: list[FnoCall],
    now: int,
    tick: Decimal | None,
    square_off: int,
    watch: list[FnoWatchSignal],
) -> int:
    """Close the calls (and the watch signals) whose stop or target Nifty reached, or all of
    them at 15:15. Returns how many calls closed."""
    items: list[Tracked] = [*calls, *watch]
    if not items:
        return 0
    found: dict[int, tuple[Decimal, decide.Exit, int]] = {}  # id() of the row
    if tick is not None:
        for c in items:
            h = decide.hit(_side(c), c.stop_level, c.target_level, tick, tick, tick)
            if h is not None:
                found[id(c)] = (h[0], h[1], now)
    else:
        minutes = [b for b in market.index1(clock.ist_day(now)) if b.ts + 60 <= now]
        for c in items:
            start = c.at_ts + decide.BAR_S  # entry: the close the signal came from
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
                    found[id(c)] = (h[0], h[1], b.ts + 60)
                    break
    late = [c for c in items if id(c) not in found] if now >= square_off else []
    if late:
        spot, _ = market.spot_vix()
        for c in late:
            found[id(c)] = (spot, "CLOSE", now)
    if not found:
        return 0
    quotes = market.quotes(sorted({c.token for c in items if id(c) in found and c.token}))
    closed = 0
    for c in items:
        if id(c) not in found:
            continue
        spot, kind, ts = found[id(c)]
        entry, stop, target = c.entry, c.stop, c.target
        if entry is None or stop is None or target is None:  # unpriced: never tracked
            continue
        q = quotes.get(c.token) if c.token else None
        at_level = spot in (c.stop_level, c.target_level)
        if kind == "STOP" and at_level:
            price = stop
        elif kind == "TARGET" and at_level:
            price = target
        else:  # 15:15 or a gap past the level: the market price now
            price = (q.bid or q.ltp) if q is not None else entry
        c.status, c.exit_ts, c.exit_price = kind, ts, price
        if isinstance(c, FnoCall):
            c.exit_spot = spot
            c.r = decide.r_multiple(entry, stop, price)
            _send_exit(db, c)
            closed += 1
    db.flush()
    return closed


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
    tier_of: dict[str, Tier] | None = None,
) -> int:
    """At a fresh 5-minute close: every strategy looks at it (watch signals, app only), and the
    calling ones may make a call. Returns the number of calls made (0 or 1)."""
    close_ts = _bar_due(s, now, today)
    if close_ts is None:
        return 0
    s.last_bar_ts = close_ts - decide.BAR_S
    db.flush()
    if decide.too_late_or_early(close_ts) or now >= clock.session(today).square_off - 15 * 60:
        return 0
    todays = calls_on(db, today)
    may_call = bool(on) and (
        len(todays) < decide.MAX_CALLS_A_DAY and not any(c.status == OPEN for c in todays)
    )
    index5 = market.index5(first_day(today, 3), today)
    done = decide.closed(index5, close_ts)
    if not done or done[-1].ts != close_ts - decide.BAR_S:
        if alerting:
            notice(db, s, "stale", "No fresh Nifty candle from Angel: a call was skipped.", today)
        return 0
    fut = near_future(store.futures(db, NIFTY.key, today), today)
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
    seen = _watch_counts(db, today)
    hits = decide.scan(
        ALL, {st.key: replace(base, trades_today=seen.get(st.key, 0)) for st in ALL}, spot
    )
    call: FnoCall | None = None
    if may_call:
        ctxs: dict[str, Context] = {
            st.key: replace(base, trades_today=sum(1 for c in todays if c.strategy == st.key))
            for st in on
        }
        picked = decide.pick(on, ctxs)
        if picked is not None and picked.signal.valid_at(spot):
            hits = decide.with_call(hits, picked)
            call = _make_call(
                db,
                s,
                market,
                picked,
                hits,
                alerting,
                spot,
                expiry,
                today,
                now,
                close_ts,
                prices_for,
            )
    tiers_now = tier_of or {}
    rows = _save_watch(db, s, market, hits, call, spot, expiry, today, now, close_ts, tiers_now)
    for st in pairs.due(close_ts, today == expiry, seen):
        t = tiers_now.get(st.key, "untested")
        try:
            pair = pairs.build(db, market, st, t, spot, expiry, today, now, close_ts)
        except Exception:  # a missing price never stops the run: tried again at the next close
            log.warning("fno_pair_price_failed", extra={"strategy": st.key}, exc_info=True)
            continue
        if pair is None:
            continue
        db.add(pair)
        db.flush()
        for user in audience(db):
            db.add(_watch_send(db, pair, user, now))
        _tell_pair(db, s, pair, alerting, pairs.entry_text(label(pair), pair, st.name, s.shadow))
        rows.append((pair, {st.key}))
    db.commit()  # the signals are saved before any auto paper trade (that commits on its own)
    for row, keys in rows:
        for user in audience(db):
            _auto_watch(db, row, keys, user, now, prices_for)
    return 1 if call is not None else 0


@dataclass(frozen=True)
class Option:
    contract: Contract
    strike: Decimal
    premiums: decide.Premiums


def _option(
    db: Session,
    market: Market,
    side: Opt,
    spot: Decimal,
    expiry: date,
    today: date,
    now: int,
    stop_level: Decimal,
    target_level: Decimal,
) -> Option | None:
    """The ATM option of the nearest expiry with its entry, stop and target premiums."""
    chain = [
        c
        for c in store.chain_contracts(db, NIFTY.key, expiry, today)
        if c.kind == side and c.strike is not None and c.expiry == expiry
    ]
    strike = decide.atm(spot, [c.strike for c in chain if c.strike is not None])
    contract = next((c for c in chain if c.strike == strike), None)
    if contract is None or strike is None:
        return None
    q = market.quotes([contract.token]).get(contract.token)
    if q is None:
        return None
    entry = q.ask or q.ltp
    mid = (q.bid + q.ask) / 2 if q.bid and q.ask else q.ltp
    p = decide.premiums(
        side,
        strike,
        expiry,
        datetime.fromtimestamp(now, clock.IST),
        spot,
        entry,
        mid,
        stop_level,
        target_level,
        fno_config.RISK_FREE_RATE,
    )
    return None if p is None else Option(contract, strike, p)


def _make_call(
    db: Session,
    s: FnoCallSettings,
    market: Market,
    picked: decide.Pick,
    hits: list[decide.Hit],
    alerting: set[str],
    spot: Decimal,
    expiry: date,
    today: date,
    now: int,
    close_ts: int,
    prices_for: PricesFor | None,
) -> FnoCall | None:
    sig = picked.signal
    opt = _option(db, market, sig.side, spot, expiry, today, now, sig.stop, sig.target)
    if opt is None:
        return None
    p = opt.premiums
    lead = picked.strategies[0]
    call = FnoCall(
        day=today,
        strategy=lead.key,
        side=sig.side,
        token=opt.contract.token,
        symbol=opt.contract.symbol,
        strike=opt.strike,
        expiry=expiry,
        lot_size=opt.contract.lot_size,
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
    # every strategy on the same side counts, the watch-only ones too
    keys = {h.strategy.key for h in decide.agreeing(hits, sig.side)} | {lead.key}
    agree = len(decide.agreeing(hits, sig.side)) - 1
    told = {u.id for u in recipients(db, s.shadow)}
    users = audience(db)
    for user in users:
        _send_call(db, call, user, now, lead.name, agree, tg and user.id in told)
    db.commit()  # the call is saved before any auto paper trade (that commits on its own)
    for user in users:
        _auto(db, call, keys, user, now, prices_for)
    log.info("fno_call", extra={"call": call.id, "strategy": lead.key, "side": sig.side})
    return call


# ---------- watch signals (every strategy, app only) ----------


def watch_on(db: Session, day: date) -> list[FnoWatchSignal]:
    q = select(FnoWatchSignal).where(FnoWatchSignal.day == day).order_by(FnoWatchSignal.at_ts)
    return list(db.scalars(q))


def _watch_counts(db: Session, day: date) -> dict[str, int]:
    """How many signals each strategy gave today (one a day, as in the backtest); signals
    against the trend were not taken, so they do not count."""
    out: dict[str, int] = {}
    for w in watch_on(db, day):
        if not w.skipped:
            for x in json.loads(w.strategies):
                out[x["k"]] = out.get(x["k"], 0) + 1
    return out


def _save_watch(
    db: Session,
    s: FnoCallSettings,
    market: Market,
    hits: list[decide.Hit],
    call: FnoCall | None,
    spot: Decimal,
    expiry: date,
    today: date,
    now: int,
    close_ts: int,
    tier_of: dict[str, Tier],
) -> list[tuple[FnoWatchSignal, set[str]]]:
    """Saves the signals; returns the ones an auto switch may buy, with their strategies."""
    buyable: list[tuple[FnoWatchSignal, set[str]]] = []
    users = audience(db)
    for side, skipped, group in decide.groups(hits):
        lead = group[0].signal
        linked = call is not None and call.side == side and not skipped
        row = FnoWatchSignal(
            day=today,
            at_ts=close_ts - decide.BAR_S,
            side=side,
            strategies=json.dumps(
                [
                    {
                        "k": h.strategy.key,
                        "r": h.signal.reason[:160],
                        "t": tier_of.get(h.strategy.key, "untested"),
                    }
                    for h in group
                ]
            ),
            skipped=skipped,
            call_id=call.id if linked and call is not None else None,
            valid_till=now + decide.VALID_S,
            spot=spot,
            stop_level=call.stop_level if linked and call is not None else lead.stop,
            target_level=call.target_level if linked and call is not None else lead.target,
        )
        if linked and call is not None:
            _priced(
                row,
                call.token,
                call.symbol,
                call.strike,
                expiry,
                call.lot_size,
                call.entry,
                call.max_entry,
                call.stop,
                call.target,
            )
        elif not skipped:
            try:
                opt = _option(db, market, side, spot, expiry, today, now, lead.stop, lead.target)
            except Exception:  # a missing price never stops the run: the signal shows without it
                log.warning("fno_watch_price_failed", extra={"side": side})
                opt = None
            if opt is not None:
                p = opt.premiums
                _priced(
                    row,
                    opt.contract.token,
                    opt.contract.symbol,
                    opt.strike,
                    expiry,
                    opt.contract.lot_size,
                    p.entry,
                    p.max_entry,
                    p.stop,
                    p.target,
                )
        db.add(row)
        db.flush()
        for user in users:
            db.add(_watch_send(db, row, user, now))
        if not skipped and row.call_id is None and row.token is not None:
            buyable.append((row, {h.strategy.key for h in group}))
    db.flush()
    return buyable


def _priced(
    row: FnoWatchSignal,
    token: str,
    symbol: str,
    strike: Decimal,
    expiry: date,
    lot_size: int,
    entry: Decimal,
    max_entry: Decimal,
    stop: Decimal,
    target: Decimal,
) -> None:
    row.token, row.symbol, row.strike, row.expiry, row.lot_size = (
        token,
        symbol,
        strike,
        expiry,
        lot_size,
    )
    row.entry, row.max_entry, row.stop, row.target = entry, max_entry, stop, target


def _tell_pair(
    db: Session, s: FnoCallSettings, w: FnoWatchSignal, alerting: set[str], text: str
) -> None:
    """Telegram for a straddle / strangle, when its strategy's alert switch is on."""
    if json.loads(w.strategies)[0]["k"] not in alerting:
        return
    for user in recipients(db, s.shadow):
        link = alerts.link_of(db, user.id)
        if link is None or link.chat_id is None or paused(db, user.id, w.day):
            continue
        telegram.send_message(link.chat_id, text, [[("Open Calls", f"{SITE_URL}/fno/calls")]])


def _watch_send(db: Session, w: FnoWatchSignal, user: User, now: int) -> FnoWatchSend:
    send = FnoWatchSend(signal_id=w.id, user_id=user.id, lots=0, skip="")
    if w.call_id is not None:
        send.skip = "call"  # taken from the call itself
    elif w.skipped:
        send.skip = "against the trend"
    elif w.entry is None or w.stop is None or w.lot_size is None:
        send.skip = "no option price"
    else:
        n, why = _lots_for(db, user, w.day, w.entry, w.stop, w.lot_size, now)
        send.lots, send.skip = n, why
    return send


def _auto(
    db: Session,
    c: FnoCall,
    keys: set[str],
    user: User,
    now: int,
    prices_for: PricesFor | None,
) -> None:
    """The user's auto switch for any strategy behind this call: buy SMALL_LOTS at once in
    their paper wallet, with their own session. A problem leaves it for a manual tap, with
    the reason."""
    if prices_for is None or not keys & auto_on(db, user.id):
        return
    send = db.scalar(
        select(FnoCallSend).where(FnoCallSend.call_id == c.id, FnoCallSend.user_id == user.id)
    )
    if send is None or send.skip == "paused":
        return

    def buy(prices: FnoPrices) -> None:
        take(db, user.id, c.id, prices, now, commit=False, lots=SMALL_LOTS)
        send.auto = True

    _buy_or_note(db, send, user, prices_for, buy)


def _auto_watch(
    db: Session,
    w: FnoWatchSignal,
    keys: set[str],
    user: User,
    now: int,
    prices_for: PricesFor | None,
) -> None:
    """The same for a watch signal: strategies still in testing are bought this way."""
    if prices_for is None or not keys & auto_on(db, user.id) or paused(db, user.id, w.day):
        return
    send = db.scalar(
        select(FnoWatchSend).where(FnoWatchSend.signal_id == w.id, FnoWatchSend.user_id == user.id)
    )
    if send is None:
        return

    def buy(prices: FnoPrices) -> None:
        take_watch(db, user.id, w.id, prices, now, lots=SMALL_LOTS, source="auto")

    _buy_or_note(db, send, user, prices_for, buy)


def _buy_or_note(
    db: Session,
    send: FnoCallSend | FnoWatchSend,
    user: User,
    prices_for: PricesFor,
    buy: Callable[[FnoPrices], None],
) -> None:
    try:
        prices = prices_for(user)
        if prices is None:
            raise OrderError("Log in to Angel for the day.")
        buy(prices)
        db.commit()
        return
    except OrderError as exc:
        db.rollback()
        why = str(exc)
    except Exception:
        db.rollback()
        log.exception("fno_auto_buy_failed", extra={"user": user.id})
        why = "Angel did not answer."
    if send.order_id is None:
        send.skip = (AUTO_NOTE + why)[:80]
        db.commit()


def _lots_for(
    db: Session, user: User, day: date, entry: Decimal, stop: Decimal, lot_size: int, now: int
) -> tuple[int, str]:
    """The user's lots for a buy at `entry` with `stop` (1% of their capital at risk) and,
    when zero, why (capital rules, cash)."""
    gate = history.gate(db, user.id, now)
    if gate.blocked:
        return 0, gate.blocked[:80]
    acc = service.account(db, user.id)
    book = service.build_book(db, user.id, acc.opening, day)
    cash = book.cash - service.blocked(service.live_orders(db, user.id), book) - PAPER.locked
    return decide.lots(gate.equity, gate.risk_pct, entry, stop, lot_size, cash)


def label(c: FnoCall | FnoWatchSignal) -> str:
    """NIFTY 23 DEC 24500 CE; a pair: NIFTY 23 DEC 24500 CE + 24500 PE"""
    if c.expiry is None or c.strike is None:
        return f"NIFTY {c.side}"
    head = f"NIFTY {c.expiry:%d %b}".upper()
    if isinstance(c, FnoWatchSignal) and c.strike2 is not None:
        return f"{head} {c.strike:.0f} CE + {c.strike2:.0f} PE"
    return f"{head} {c.strike:.0f} {c.side}"


def _send_call(
    db: Session, c: FnoCall, user: User, now: int, name: str, agree: int, tg: bool
) -> None:
    """Saves the call for the user (shown in the app); Telegram only when `tg`."""
    send = FnoCallSend(call_id=c.id, user_id=user.id, lots=0, skip="")
    db.add(send)
    if paused(db, user.id, c.day):
        send.skip = "paused"
        return
    n, why = _lots_for(db, user, c.day, c.entry, c.stop, c.lot_size, now)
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


def _size(send_lots: int, skip: str, lots: int | None) -> int:
    """The lots to buy: the user's 1%-risk lots, or SMALL_LOTS when asked (paper only, so it
    may go past the 1% sizing; cash and the capital rules are still checked by the order)."""
    if lots is None:
        if send_lots <= 0:
            raise OrderError(f"No lots for you here: {skip or 'not sent'}.")
        return send_lots
    if lots != SMALL_LOTS:
        raise OrderError(f"Lots must be {SMALL_LOTS} or your sized lots.")
    if skip == "paused":
        raise OrderError("Calls are paused for you today.")
    return lots


def take(
    db: Session,
    user_id: int,
    call_id: int,
    prices: FnoPrices,
    now: int,
    commit: bool = True,
    lots: int | None = None,
) -> int:
    """Buy the call's option in the user's paper wallet at market, with the call's stop and
    target; returns the order id. `lots`: SMALL_LOTS instead of the user's sized lots. Raises
    OrderError with a message for the user."""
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
    size = _size(send.lots, send.skip, lots)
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
        lots=size,
        target=c.target if c.target > price else None,
        stop=c.stop if c.stop < price else None,
        source="call",
    )
    row = orders.place(db, user_id, req, prices, now)
    send.order_id = row.id
    if commit:
        db.commit()
    return row.id


def take_watch(
    db: Session,
    user_id: int,
    signal_id: int,
    prices: FnoPrices,
    now: int,
    lots: int | None = None,
    source: str = "watch",
) -> int:
    """Buy a watch signal's option in the user's paper wallet, like a call: at market, with
    its stop and target, only while it is valid. Returns the order id."""
    w = db.get(FnoWatchSignal, signal_id)
    send = db.scalar(
        select(FnoWatchSend).where(
            FnoWatchSend.signal_id == signal_id, FnoWatchSend.user_id == user_id
        )
    )
    if w is None or send is None:
        raise OrderError("This signal is not yours.")
    if send.order_id is not None:
        raise OrderError("You already took this signal.")
    if w.skipped:
        raise OrderError("This signal is against today's trend.")
    if w.call_id is not None:
        raise OrderError("Take it from its call.")
    if now > w.valid_till:
        raise OrderError("This signal has expired (valid for 10 minutes).")
    if w.token2 is not None:
        size = _size(send.lots, send.skip, lots)
        return pairs.take(db, user_id, w, send, size, prices, now, source)
    if w.token is None or w.stop is None or w.target is None or w.max_entry is None:
        raise OrderError("This signal has no option price.")
    size = _size(send.lots, send.skip, lots)
    q = prices.quotes([w.token]).get(w.token)
    price = (q.ask or q.ltp) if q is not None else None
    if price is None:
        raise OrderError("No price for this option right now. Try again.")
    if price > w.max_entry:
        raise OrderError(f"The price ₹{price} is above the max entry ₹{w.max_entry}.")
    req = OrderRequest(
        token=w.token,
        side="buy",
        product="MIS",
        kind="MARKET",
        lots=size,
        target=w.target if w.target > price else None,
        stop=w.stop if w.stop < price else None,
        source=source,
    )
    row = orders.place(db, user_id, req, prices, now)
    send.order_id = row.id
    db.commit()
    return row.id


def watch_for(db: Session, user_id: int, day: date) -> list[tuple[FnoWatchSignal, FnoWatchSend]]:
    """Today's watch signals with the user's own lots and order, newest first."""
    q = (
        select(FnoWatchSignal, FnoWatchSend)
        .join(FnoWatchSend, FnoWatchSend.signal_id == FnoWatchSignal.id)
        .where(FnoWatchSend.user_id == user_id, FnoWatchSignal.day == day)
        .order_by(FnoWatchSignal.at_ts.desc(), FnoWatchSignal.side)
    )
    return [(w, m) for w, m in db.execute(q)]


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
