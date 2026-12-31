"""F&O live calls: the watcher's run (Cloudflare, secret header), the calls page, one-tap paper
trade, each user's pause, and the owner's switches (strategy alerts, shadow mode)."""

import json
import logging
from dataclasses import asdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, and_, select
from sqlalchemy.orm import Session

from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, config_or_503
from backend.api.routes.cron import BULK_THROTTLE, require_cron
from backend.api.routes.fno import owner_client
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import FnoCall, FnoCallSend, FnoWatchSend, FnoWatchSignal, User, utcnow
from backend.fno.calls import decide, pairs
from backend.fno.calls import service as calls
from backend.fno.calls.market import AngelMarket
from backend.fno.calls.service import SMALL_LOTS
from backend.fno.calls.taken import Taken, both, taken
from backend.fno.paper import service as paper
from backend.fno.paper.orders import OrderError
from backend.fno.paper.prices import AngelFnoPrices
from backend.fno.strategies import BY_KEY
from backend.paper import clock
from backend.services import api_keys, relay, sessions

log = logging.getLogger("trade_lab.fno_calls")
router = APIRouter()

HISTORY_DAYS = 30


def _is_owner(user: User) -> bool:
    return user.client_code == config.owner_client_code()


# ---------- the watcher's run ----------


class PairSeen(BaseModel):
    """A running straddle / strangle as the watcher sees it, from the options' own ticks."""

    id: int
    peak: Decimal = Field(gt=0, lt=1_000_000)  # the best combined price so far
    last: Decimal | None = Field(default=None, gt=0, lt=1_000_000)  # it fell to the floor


class RunIn(BaseModel):
    tick: Decimal | None = Field(default=None, gt=0, lt=1_000_000)  # Nifty crossed a level
    backup: bool = False  # sent by the 1-minute alarm because the watcher is down
    ticket: bool = False  # the watcher needs the owner's Angel tokens for its socket
    pairs: list[PairSeen] = Field(default=[], max_length=20)


class WatchOut(BaseModel):
    kind: str  # call | watch: their ids overlap
    id: int
    side: str
    stop: Decimal
    target: Decimal


class PairWatchOut(BaseModel):
    id: int
    tokens: list[str]
    entry: Decimal
    peak: Decimal
    stop_pct: Decimal
    arm_pct: Decimal
    give_pct: Decimal


class RunOut(BaseModel):
    active: bool
    watch: list[WatchOut]
    pairs: list[PairWatchOut] = []
    made: int
    closed: int
    note: str
    ticket: str | None = None


def _rule(w: FnoWatchSignal) -> dict[str, Decimal]:
    r = pairs.rule_of(w)
    return {"stop_pct": r.stop_pct, "arm_pct": r.arm_pct, "give_pct": r.give_pct}


def _ticket(db: Session) -> str | None:
    """The owner's tokens sealed for the watcher (same seal as the live relay)."""
    enc_key = config_or_503(config.session_key)
    owner = sessions.find_user(db, config.owner_client_code())
    session = sessions.latest_for_client(db, config.owner_client_code())
    api_key = api_keys.for_user(owner, enc_key) if owner else None
    if owner is None or session is None or api_key is None:
        return None
    relay_key = config_or_503(config.relay_key)
    return relay.issue(owner, session, api_key, enc_key, relay_key, utcnow()).value


@router.post("/api/cron/fno/calls/run", response_model=RunOut, dependencies=[Depends(require_cron)])
def run(body: RunIn, db: Db, angel: Angel) -> RunOut:
    """Just after each 5-minute close (and when a tick crosses an open level): check the
    open calls and signals, then let the strategies look at the candle that just closed."""
    client = owner_client(db, angel)
    market = AngelMarket(client, calls.NIFTY.index_token) if client else None

    def prices_for(user: User) -> AngelFnoPrices | None:
        """Auto paper trade: each user's own Angel session (none = left for a manual tap)."""
        key = config_or_503(config.session_key)
        session = sessions.latest_for_client(db, user.client_code)
        api_key = api_keys.for_user(user, key)
        if session is None or api_key is None:
            return None
        c = angel(api_key, sessions.angel_jwt(session, key))
        c.throttle(BULK_THROTTLE)
        return AngelFnoPrices(c, calls.NIFTY.index_token)

    seen = {p.id: pairs.Seen(p.peak, p.last) for p in body.pairs}
    res = calls.run(db, market, paper.now_ts(), body.tick, body.backup, prices_for, seen)
    out = RunOut(
        active=res.active,
        watch=[
            WatchOut(kind=w.kind, id=w.id, side=w.side, stop=w.stop, target=w.target)
            for w in res.watch
        ],
        pairs=[
            PairWatchOut(
                id=w.id,
                tokens=[t for t in (w.token, w.token2) if t],
                entry=w.entry,
                peak=w.peak or w.entry,
                **_rule(w),
            )
            for w in res.pairs
            if w.entry is not None
        ],
        made=res.made,
        closed=res.closed,
        note=res.note,
    )
    if body.ticket and (res.watch or res.pairs):
        out.ticket = _ticket(db)
    log.info("fno_calls_run", extra={"made": res.made, "closed": res.closed, "note": res.note})
    return out


def wake_watcher() -> None:
    """Switching a strategy on during the day starts the watcher at once."""
    url = config.watcher_url()
    if not url:
        return
    try:
        secret = config.cron_secret()
    except config.ConfigError:
        return
    try:
        httpx.post(f"{url}/wake", headers={"Authorization": f"Bearer {secret}"}, timeout=5)
    except httpx.HTTPError as exc:
        log.warning("watcher_wake_failed", extra={"error": type(exc).__name__})


# ---------- the calls page ----------


class TradeOut(BaseModel):
    """The user's own paper trade of a call or signal."""

    ts: int  # when it was bought
    price: Decimal
    qty: int
    auto: bool  # by the user's auto switch
    exit: Decimal | None  # average sell price; None while they still hold it
    exit_ts: int | None
    closed_by: str | None  # TARGET, STOP, EXIT, SQUAREOFF, SETTLE
    charges: Decimal | None
    net: Decimal | None  # after charges


class MineOut(BaseModel):
    lots: int
    skip: str
    order_id: int | None
    auto: bool = False  # bought by the user's auto switch
    auto_note: str = ""  # why the auto buy did not go through
    trade: TradeOut | None = None


class CallOut(BaseModel):
    id: int
    day: date
    strategy: str
    strategy_name: str
    side: str
    symbol: str
    label: str
    strike: Decimal
    expiry: date
    reason: str
    at_ts: int
    valid_till: int
    spot: Decimal
    stop_level: Decimal
    target_level: Decimal
    entry: Decimal
    max_entry: Decimal
    stop: Decimal
    target: Decimal
    status: str
    exit_ts: int | None
    exit_spot: Decimal | None
    exit_price: Decimal | None
    r: Decimal | None
    test: bool
    mine: MineOut | None
    would: Decimal | None = None  # closed call: P&L before charges had the user's lots been bought
    token: str = ""
    lot_size: int = 0
    small: Decimal | None = None  # closed: P&L before charges at SMALL_LOTS
    testing: bool = True  # False: all its strategies are off in Testing (only in the wallet)


class ScoreOut(BaseModel):
    calls: int
    wins: int
    avg_r: Decimal | None
    total_r: Decimal


class SwitchOut(BaseModel):
    key: str
    name: str
    alerts: bool


class WhyOut(BaseModel):
    key: str
    name: str
    tier: str  # live | pass | near | few | fail | untested
    reason: str


class WatchMineOut(BaseModel):
    lots: int
    skip: str
    order_id: int | None
    auto: bool = False
    auto_note: str = ""
    trade: TradeOut | None = None


class PairOut(BaseModel):
    """A straddle / strangle: the put beside the signal's own `token` (the call). It is sold
    when both together fall to the floor worked out from `peak` and these three numbers."""

    token2: str
    peak: Decimal
    stop_pct: Decimal
    arm_pct: Decimal
    give_pct: Decimal
    order2_id: int | None  # the user's order for the put


class WatchSignalOut(BaseModel):
    """A signal from any strategy at a 5-minute close (watch: app only, today only)."""

    id: int
    at_ts: int
    side: str
    skipped: bool  # against the day's trend
    call_id: int | None  # the same signal made a call (shown on the call's card)
    strategies: list[WhyOut]
    valid_till: int
    spot: Decimal
    stop_level: Decimal
    target_level: Decimal
    label: str
    entry: Decimal | None
    max_entry: Decimal | None
    stop: Decimal | None
    target: Decimal | None
    mine: WatchMineOut
    token: str | None = None
    lot_size: int | None = None
    status: str = "OPEN"  # OPEN | STOP | TARGET | CLOSE, as if bought at `entry`
    exit_ts: int | None = None
    exit_price: Decimal | None = None
    r: Decimal | None = None
    small: Decimal | None = None  # closed: P&L before charges at SMALL_LOTS
    testing: bool = True  # as on a call
    pair: PairOut | None = None


class CallsOut(BaseModel):
    calls: list[CallOut]
    watch: list[WatchSignalOut] = []  # today's, newest first
    score: ScoreOut
    switches: list[SwitchOut]
    paused: bool
    shadow: bool
    owner: bool
    today: date
    server_ts: int
    auto: list[str] = []  # the user's strategies on auto paper trade
    small_lots: int = SMALL_LOTS
    testing: int = 0  # how many strategies the user has on in Testing


def _trade(mine: dict[int, Taken], order_id: int | None, auto: bool = False) -> TradeOut | None:
    t = mine.get(order_id) if order_id is not None else None
    return TradeOut(**{**asdict(t), "auto": t.auto or auto}) if t else None


def _watch_trade(w: FnoWatchSignal, m: FnoWatchSend | None, mine: dict[int, Taken]) -> Taken | None:
    if m is None or m.order_id is None:
        return None
    first = mine.get(m.order_id)
    if m.order2_id is None:
        return first
    return both(first, mine.get(m.order2_id), w.status if m.sold else None)


def _skip(skip: str) -> tuple[str, str]:
    """A send's `skip` as (why no lots, why the auto buy did not go through)."""
    if skip.startswith(calls.AUTO_NOTE):
        return "", skip.removeprefix(calls.AUTO_NOTE)
    return skip, ""


def _call_out(
    c: FnoCall, mine: FnoCallSend | None, trades: dict[int, Taken], testing: bool
) -> CallOut:
    return CallOut(
        id=c.id,
        day=c.day,
        strategy=c.strategy,
        strategy_name=calls.strategy_name(c.strategy),
        side=c.side,
        symbol=c.symbol,
        label=calls.label(c),
        strike=c.strike,
        expiry=c.expiry,
        reason=c.reason,
        at_ts=c.at_ts,
        valid_till=c.valid_till,
        spot=c.spot,
        stop_level=c.stop_level,
        target_level=c.target_level,
        entry=c.entry,
        max_entry=c.max_entry,
        stop=c.stop,
        target=c.target,
        status=c.status,
        exit_ts=c.exit_ts,
        exit_spot=c.exit_spot,
        exit_price=c.exit_price,
        r=c.r,
        test=c.test,
        mine=(
            MineOut(
                lots=mine.lots,
                skip=_skip(mine.skip)[0],
                order_id=mine.order_id,
                auto=mine.auto,
                auto_note=_skip(mine.skip)[1],
                trade=_trade(trades, mine.order_id, mine.auto),
            )
            if mine
            else None
        ),
        would=_would(c, mine),
        token=c.token,
        lot_size=c.lot_size,
        small=_small(c.entry, c.exit_price, c.lot_size),
        testing=testing,
    )


def _why(w: FnoWatchSignal, reason: bool = True) -> list[WhyOut]:
    return [
        WhyOut(
            key=x["k"],
            name=calls.strategy_name(x["k"]),
            tier=x["t"],
            reason=x["r"] if reason else "",
        )
        for x in json.loads(w.strategies)
    ]


def _pair_out(w: FnoWatchSignal, mine: FnoWatchSend | None) -> PairOut | None:
    if w.token2 is None or w.entry is None:
        return None
    return PairOut(
        token2=w.token2,
        peak=w.peak or w.entry,
        order2_id=mine.order2_id if mine else None,
        **_rule(w),
    )


def _watch_out(
    w: FnoWatchSignal, mine: FnoWatchSend, trades: dict[int, Taken], testing: bool
) -> WatchSignalOut:
    return WatchSignalOut(
        id=w.id,
        at_ts=w.at_ts,
        side=w.side,
        skipped=w.skipped,
        call_id=w.call_id,
        strategies=_why(w),
        valid_till=w.valid_till,
        spot=w.spot,
        stop_level=w.stop_level,
        target_level=w.target_level,
        label=calls.label(w),
        entry=w.entry,
        max_entry=w.max_entry,
        stop=w.stop,
        target=w.target,
        mine=WatchMineOut(
            lots=mine.lots,
            skip=_skip(mine.skip)[0],
            order_id=mine.order_id,
            auto=mine.order_id in trades and trades[mine.order_id].auto,
            auto_note=_skip(mine.skip)[1],
            trade=TradeOut(**asdict(t)) if (t := _watch_trade(w, mine, trades)) else None,
        ),
        token=w.token,
        lot_size=w.lot_size,
        status=w.status,
        exit_ts=w.exit_ts,
        exit_price=w.exit_price,
        r=(
            decide.r_multiple(w.entry, w.stop, w.exit_price)
            if w.entry is not None and w.stop is not None and w.exit_price is not None
            else None
        ),
        small=_small(w.entry, w.exit_price, w.lot_size),
        testing=testing,
        pair=_pair_out(w, mine),
    )


def _small(
    entry: Decimal | None, exit_price: Decimal | None, lot_size: int | None
) -> Decimal | None:
    """P&L before charges at SMALL_LOTS, once the trade is over."""
    if entry is None or exit_price is None or not lot_size:
        return None
    return ((exit_price - entry) * calls.SMALL_LOTS * lot_size).quantize(Decimal("0.01"))


def _would(c: FnoCall, mine: FnoCallSend | None) -> Decimal | None:
    if c.exit_price is None or mine is None or mine.lots <= 0:
        return None
    return ((c.exit_price - c.entry) * mine.lots * c.lot_size).quantize(Decimal("0.01"))


def _own_send(user_id: int) -> ColumnElement[bool]:
    return and_(FnoCallSend.call_id == FnoCall.id, FnoCallSend.user_id == user_id)


@router.get("/api/fno/calls", response_model=CallsOut)
def list_calls(found: Found, db: Db) -> CallsOut:
    """Today's calls (the score over the last 30 days). Calls and signals are the same for
    every user; lots and the paper order are their own. Older days: /api/fno/calls/history."""
    user, _ = found
    now = paper.now_ts()
    today = clock.ist_day(now)
    since = today - timedelta(days=HISTORY_DAYS)
    rows = list(
        db.execute(
            select(FnoCall, FnoCallSend)
            .outerjoin(FnoCallSend, _own_send(user.id))
            .where(FnoCall.day >= since)
            .order_by(FnoCall.id.desc())
        )
    )
    s = calls.settings(db)
    on = calls.alert_switches(db)
    db.commit()
    sc = calls.score([c for c, _ in rows])
    off = calls.testing_off(db, user.id)  # hidden in Testing, unless on Telegram
    watch = [
        (w, m, any(x["k"] not in off for x in json.loads(w.strategies)))
        for w, m in calls.watch_for(db, user.id, today)
    ]
    todays = [
        (c, m, c.strategy not in off or on.get(c.strategy, False))
        for c, m in rows
        if c.day == today
    ]
    trades = taken(
        db,
        user.id,
        [m.order_id for _, m, _ in todays if m]
        + [x for _, m, _ in watch for x in (m.order_id, m.order2_id)],
    )
    return CallsOut(
        calls=[
            _call_out(c, m, trades, shown)
            for c, m, shown in todays
            if shown or (m and m.order_id is not None)
        ],
        watch=[
            _watch_out(w, m, trades, shown)
            for w, m, shown in watch
            if shown or m.order_id is not None
        ],
        score=ScoreOut(calls=sc.calls, wins=sc.wins, avg_r=sc.avg_r, total_r=sc.total_r),
        switches=[
            SwitchOut(key=k, name=st.name, alerts=on.get(k, False)) for k, st in BY_KEY.items()
        ],
        paused=calls.paused(db, user.id, today),
        shadow=s.shadow,
        owner=_is_owner(user),
        today=today,
        server_ts=now,
        auto=sorted(calls.auto_on(db, user.id)),
        testing=len(BY_KEY.keys() - off),
    )


class HistoryItemOut(BaseModel):
    kind: str  # call | watch
    id: int
    day: date
    at_ts: int
    side: str
    label: str
    strategies: list[WhyOut]  # that gave the signal (no reasons)
    entry: Decimal
    stop: Decimal | None
    target: Decimal | None
    lot_size: int
    status: str  # OPEN | TARGET | STOP | CLOSE
    exit_ts: int | None
    exit_price: Decimal | None
    r: Decimal | None
    small: Decimal | None  # P&L before charges at SMALL_LOTS
    test: bool = False
    trade: TradeOut | None = None  # the user's own, if they took it
    pair: PairOut | None = None


class HistoryOut(BaseModel):
    start: date
    end: date
    items: list[HistoryItemOut]  # newest first


MAX_HISTORY_DAYS = 3 * 366


@router.get("/api/fno/calls/history", response_model=HistoryOut)
def history(
    found: Found,
    db: Db,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
) -> HistoryOut:
    """The calls and watch signals between two days (kept for ever), each with its result at
    SMALL_LOTS and the user's own trade. Loaded when the range changes, never polled."""
    user, _ = found
    if end < start or (end - start).days > MAX_HISTORY_DAYS:
        raise ApiError(400, "bad_range", "Pick a range of at most 3 years.")
    sent = db.execute(
        select(FnoCall, FnoCallSend)
        .outerjoin(FnoCallSend, _own_send(user.id))
        .where(FnoCall.day >= start, FnoCall.day <= end)
    ).all()
    signals = db.execute(
        select(FnoWatchSignal, FnoWatchSend)
        .outerjoin(
            FnoWatchSend,
            and_(FnoWatchSend.signal_id == FnoWatchSignal.id, FnoWatchSend.user_id == user.id),
        )
        .where(
            FnoWatchSignal.day >= start,
            FnoWatchSignal.day <= end,
            FnoWatchSignal.skipped.is_(False),
            FnoWatchSignal.entry.is_not(None),
        )
    ).all()
    agreed = {w.call_id: _why(w, reason=False) for w, _ in signals if w.call_id is not None}
    orders = [m.order_id for _, m in sent if m]
    orders += [x for _, s in signals if s for x in (s.order_id, s.order2_id)]
    trades = taken(db, user.id, orders)
    items: list[HistoryItemOut] = []
    for c, m in sent:
        own = WhyOut(key=c.strategy, name=calls.strategy_name(c.strategy), tier="live", reason="")
        items.append(
            HistoryItemOut(
                kind="call",
                id=c.id,
                day=c.day,
                at_ts=c.at_ts,
                side=c.side,
                label=calls.label(c),
                strategies=agreed.get(c.id) or [own],
                entry=c.entry,
                stop=c.stop,
                target=c.target,
                lot_size=c.lot_size,
                status=c.status,
                exit_ts=c.exit_ts,
                exit_price=c.exit_price,
                r=c.r,
                small=_small(c.entry, c.exit_price, c.lot_size),
                test=c.test,
                trade=_trade(trades, m.order_id if m else None, bool(m and m.auto)),
            )
        )
    for w, s in signals:
        if w.call_id is not None or w.entry is None or not w.lot_size:
            continue  # shown on its call
        items.append(
            HistoryItemOut(
                kind="watch",
                id=w.id,
                day=w.day,
                at_ts=w.at_ts,
                side=w.side,
                label=calls.label(w),
                strategies=_why(w, reason=False),
                entry=w.entry,
                stop=w.stop,
                target=w.target,
                lot_size=w.lot_size,
                status=w.status,
                exit_ts=w.exit_ts,
                exit_price=w.exit_price,
                r=(
                    decide.r_multiple(w.entry, w.stop, w.exit_price)
                    if w.stop is not None and w.exit_price is not None
                    else None
                ),
                small=_small(w.entry, w.exit_price, w.lot_size),
                trade=TradeOut(**asdict(t)) if (t := _watch_trade(w, s, trades)) else None,
                pair=_pair_out(w, s),
            )
        )
    items.sort(key=lambda i: (i.at_ts, i.kind == "call"), reverse=True)
    return HistoryOut(start=start, end=end, items=items)


class TakeOut(BaseModel):
    order_id: int


class TakeIn(BaseModel):
    lots: int | None = Field(default=None, ge=1, le=100)  # None: the user's sized lots


@router.post("/api/fno/calls/{call_id}/take", response_model=TakeOut)
def take(call_id: int, found: Found, db: Db, angel: Angel, body: TakeIn | None = None) -> TakeOut:
    """One tap: buy the call's option in the user's own paper wallet (their own session)."""
    user, session = found
    client = angel_client(angel, session)
    try:
        with angel_errors(user, "fno_call_take"):
            oid = calls.take(
                db,
                user.id,
                call_id,
                AngelFnoPrices(client, calls.NIFTY.index_token),
                paper.now_ts(),
                lots=body.lots if body else None,
            )
    except OrderError as exc:
        db.rollback()
        raise ApiError(400, "call_not_taken", str(exc)) from exc
    return TakeOut(order_id=oid)


@router.post("/api/fno/calls/watch/{signal_id}/take", response_model=TakeOut)
def take_watch(
    signal_id: int, found: Found, db: Db, angel: Angel, body: TakeIn | None = None
) -> TakeOut:
    """One tap: buy a watch signal's option in the user's own paper wallet."""
    user, session = found
    client = angel_client(angel, session)
    try:
        with angel_errors(user, "fno_watch_take"):
            oid = calls.take_watch(
                db,
                user.id,
                signal_id,
                AngelFnoPrices(client, calls.NIFTY.index_token),
                paper.now_ts(),
                lots=body.lots if body else None,
            )
    except OrderError as exc:
        db.rollback()
        raise ApiError(400, "signal_not_taken", str(exc)) from exc
    return TakeOut(order_id=oid)


class OnIn(BaseModel):
    on: bool


@router.post("/api/fno/calls/pause", response_model=CallsOut)
def pause(body: OnIn, found: Found, db: Db) -> CallsOut:
    """The user's own pause for today (no calls to them); off = resume."""
    user, _ = found
    calls.set_pause(db, user.id, clock.ist_day(paper.now_ts()) if body.on else None)
    return list_calls(found, db)


@router.post("/api/fno/calls/shadow", response_model=CallsOut)
def shadow(body: OnIn, found: Found, db: Db) -> CallsOut:
    """Owner only: shadow mode on = Telegram to the owner only, calls marked TEST (both users
    see them in the app)."""
    user, _ = found
    if not _is_owner(user):
        raise ApiError(403, "owner_only", "Only the owner can change this.")
    s = calls.settings(db, lock=True)
    s.shadow = body.on
    db.commit()
    return list_calls(found, db)


class AutoIn(BaseModel):
    strategy: str = Field(max_length=40)
    on: bool


@router.post("/api/fno/calls/auto", response_model=CallsOut)
def set_auto(body: AutoIn, found: Found, db: Db) -> CallsOut:
    """The user's own switch: on = this strategy's calls and signals are bought at once in
    their paper wallet (shadow mode too); off = they are only shown."""
    user, _ = found
    if body.strategy not in BY_KEY:
        raise ApiError(404, "no_strategy", "Unknown strategy.")
    calls.set_auto(db, user.id, body.strategy, body.on)
    return list_calls(found, db)


class TestingIn(BaseModel):
    strategy: str | None = Field(default=None, max_length=40)  # None: every strategy
    on: bool


class TestingOut(BaseModel):
    off: list[str]  # hidden from the user's Calls page


@router.post("/api/fno/calls/testing", response_model=TestingOut)
def set_testing(body: TestingIn, found: Found, db: Db) -> TestingOut:
    """The user's own switch: off = this strategy's signals are not listed on their Calls page.
    Telegram and auto buy have their own switches."""
    user, _ = found
    if body.strategy is not None and body.strategy not in BY_KEY:
        raise ApiError(404, "no_strategy", "Unknown strategy.")
    keys = list(BY_KEY) if body.strategy is None else [body.strategy]
    return TestingOut(off=sorted(calls.set_testing(db, user.id, keys, body.on)))


@router.post("/api/fno/strategies/{strategy}/alerts", response_model=CallsOut)
def set_alerts(strategy: str, body: OnIn, found: Found, db: Db) -> CallsOut:
    """Owner only: switch live calls for one strategy on or off."""
    user, _ = found
    if not _is_owner(user):
        raise ApiError(403, "owner_only", "Only the owner can change this.")
    if strategy not in BY_KEY:
        raise ApiError(404, "no_strategy", "Unknown strategy.")
    calls.set_alert(db, strategy, body.on)
    if body.on:
        wake_watcher()
    return list_calls(found, db)
