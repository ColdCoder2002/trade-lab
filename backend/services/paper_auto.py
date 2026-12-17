"""Daily strategy auto paper-trading (1D). After the evening data and board jobs, each user's
chosen built-in strategies are checked on the last daily candle of their universe:
a new entry signal places a delivery market buy for the next open (with the strategy's
stop-loss / target as bracket legs), a new exit signal sells what the auto-trader bought.
Same guard rails as board buys. The kill switch turns it off and cancels its pending buys."""

import json
import math
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.strategy import library, signals
from backend.analytics.strategy.risk import Stop
from backend.analytics.strategy.schema import Strategy
from backend.db.models import (
    IndexMember,
    Instrument,
    PaperAuto,
    PaperOrder,
    Watchlist,
    WatchlistItem,
)
from backend.paper import clock
from backend.paper.types import LIVE
from backend.services import candles, journal, paper, paper_orders, series
from backend.services.backtests import to_candles, to_data
from backend.services.paper_orders import OrderError, OrderRequest
from backend.services.paper_prices import Prices

UNIVERSES = ("NIFTY50", "NIFTYNXT50", "NIFTYMID100", "WATCHLIST")
LOOKBACK = 500
MAX_STRATEGIES = 5
PER_TRADE_MIN, PER_TRADE_MAX = Decimal(5000), Decimal(1000000)
TWO = Decimal("0.01")


class AutoError(ValueError):
    """Invalid settings; the message is shown to the user."""


def strategies() -> list[Strategy]:
    """Built-ins the auto-trader may use: daily, long."""
    return [s for s in library.defaults() if "1D" in s.timeframes and s.side == "long"]


def settings(db: Session, user_id: int) -> PaperAuto:
    row = db.get(PaperAuto, user_id)
    if row is None:
        row = PaperAuto(
            user_id=user_id,
            enabled=False,
            strategies="[]",
            universe="NIFTY50",
            per_trade=Decimal(50000),
            last_note="",
        )
        db.add(row)
        db.commit()
    return row


def chosen(row: PaperAuto) -> list[str]:
    return [str(x) for x in json.loads(row.strategies)]


def update(
    db: Session,
    user_id: int,
    *,
    enabled: bool,
    strategy_ids: list[str],
    universe: str,
    per_trade: Decimal,
) -> PaperAuto:
    allowed = {s.id for s in strategies()}
    bad = [s for s in strategy_ids if s not in allowed]
    if bad:
        raise AutoError(f"Not a daily long strategy: {', '.join(bad[:3])}")
    if len(set(strategy_ids)) > MAX_STRATEGIES:
        raise AutoError(f"Pick at most {MAX_STRATEGIES} strategies.")
    if universe not in UNIVERSES:
        raise AutoError("Unknown stock list.")
    if not PER_TRADE_MIN <= per_trade <= PER_TRADE_MAX:
        raise AutoError("Amount per trade must be Rs 5,000 to Rs 10,00,000.")
    if enabled and not strategy_ids:
        raise AutoError("Pick at least one strategy before turning it on.")
    row = settings(db, user_id)
    was_on = row.enabled
    row.enabled = enabled
    row.strategies = json.dumps(sorted(set(strategy_ids)))
    row.universe = universe
    row.per_trade = per_trade
    row.updated_at = datetime.now(UTC)
    db.commit()
    if was_on and not enabled:
        kill(db, user_id)
    return row


def kill(db: Session, user_id: int) -> int:
    """Kill switch: off, and its pending buys cancelled (open positions stay, with their legs)."""
    row = settings(db, user_id)
    row.enabled = False
    n = 0
    stamp = datetime.now(UTC)
    for o in db.scalars(
        select(PaperOrder).where(
            PaperOrder.user_id == user_id,
            PaperOrder.source == "auto",
            PaperOrder.role == "ENTRY",
            PaperOrder.status.in_(LIVE),
        )
    ):
        o.status, o.reason, o.updated_at = "CANCELLED", "Auto-trading switched off", stamp
        n += 1
    db.commit()
    return n


def universe_tokens(db: Session, user_id: int, universe: str) -> list[str]:
    if universe == "WATCHLIST":
        q = (
            select(WatchlistItem.token)
            .join(Watchlist, Watchlist.id == WatchlistItem.watchlist_id)
            .where(Watchlist.user_id == user_id)
        )
    else:
        q = select(IndexMember.token).where(IndexMember.index_symbol == universe)
    return sorted(set(db.scalars(q)))


def edge(flags: list[bool]) -> bool:
    """True on the last candle and not on the one before: a new signal, not a lasting state."""
    return bool(flags) and flags[-1] and (len(flags) < 2 or not flags[-2])


def leg_pct(stop: Stop | None, close: Decimal, atr_pct: Decimal) -> Decimal | None:
    """A strategy stop / target as % of the entry."""
    if stop is None:
        return None
    if stop.kind == "pct":
        v = Decimal(repr(stop.value))
    elif stop.kind == "points":
        v = Decimal(repr(stop.value)) / close * 100 if close else Decimal(0)
    else:
        v = atr_pct * Decimal(repr(stop.value))
    return v.quantize(TWO, ROUND_HALF_UP) if v > 0 else None


@dataclass
class Signal:
    token: str
    symbol: str
    side: str  # buy / sell
    strategy_id: str
    close: Decimal
    stop_pct: Decimal | None = None
    target_pct: Decimal | None = None


@dataclass
class RunResult:
    buys: list[str] = field(default_factory=list)
    sells: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)


def scan(db: Session, user_id: int, row: PaperAuto, day: date) -> list[Signal]:
    """New entry / exit signals on `day`'s candle; stocks not updated to `day` are skipped."""
    picked = [s for s in strategies() if s.id in set(chosen(row))]
    out: list[Signal] = []
    insts = {
        i.token: i
        for i in db.scalars(
            select(Instrument).where(
                Instrument.token.in_(universe_tokens(db, user_id, row.universe))
            )
        )
    }
    for token, inst in sorted(insts.items(), key=lambda kv: kv[1].symbol):
        bars = (candles.load(db, token, "1d") or [])[-LOOKBACK:]
        if len(bars) < 30 or series.ist(bars[-1].ts).date() != day:
            continue
        ev = signals.Evaluator(to_data(to_candles(bars)))
        close = Decimal(bars[-1].c).scaleb(-2)
        a = journal.atr_pct(bars, day)
        for s in picked:
            if edge([v is True for v in ev.rule(s.exit)]):
                out.append(Signal(token, inst.symbol, "sell", s.id, close))
            elif edge([v is True for v in ev.rule(s.entry)]):
                out.append(
                    Signal(
                        token,
                        inst.symbol,
                        "buy",
                        s.id,
                        close,
                        leg_pct(s.stop_loss, close, a),
                        leg_pct(s.target, close, a),
                    )
                )
    return out


def auto_held(db: Session, user_id: int, day: date) -> dict[str, int]:
    """Delivery shares in stocks the auto-trader bought (token -> qty)."""
    bought = set(
        db.scalars(
            select(PaperOrder.token).where(
                PaperOrder.user_id == user_id,
                PaperOrder.source == "auto",
                PaperOrder.side == "buy",
                PaperOrder.status == "FILLED",
            )
        )
    )
    book = paper.build_book(db, user_id, paper.account(db, user_id).opening, day)
    return {t: book.qty(t, "CNC") for t in bought if book.qty(t, "CNC") > 0}


def pending_auto_buys(db: Session, user_id: int) -> set[str]:
    """Stocks with an auto buy order still waiting for the open (not bought twice)."""
    return set(
        db.scalars(
            select(PaperOrder.token).where(
                PaperOrder.user_id == user_id,
                PaperOrder.source == "auto",
                PaperOrder.side == "buy",
                PaperOrder.status == "OPEN",
            )
        )
    )


def last_session(today: date) -> date:
    """Today if it is a trading day, else the trading day before."""
    d = today
    while not clock.trading_days(d, d):
        d -= timedelta(days=1)
    return d


def run(db: Session, user_id: int, prices: Prices, now: int) -> RunResult:
    row = settings(db, user_id)
    res = RunResult()
    if not row.enabled:
        return res
    last = last_session(clock.ist_day(now))
    if row.last_run == last:
        return res  # already ran for this session (the job can start twice)
    held = auto_held(db, user_id, last)
    pending = pending_auto_buys(db, user_id)
    sigs = scan(db, user_id, row, last)
    sold: set[str] = set()
    for s in sigs:
        if s.side != "sell" or s.token not in held or s.token in sold:
            continue
        inst = db.get(Instrument, s.token)
        if inst is None:
            continue
        try:
            paper_orders.place(
                db,
                user_id,
                inst,
                OrderRequest("sell", "CNC", "MARKET", held[s.token], source="auto"),
                prices,
                now,
            )
            res.sells.append(f"{s.symbol} ({s.strategy_id})")
            sold.add(s.token)
        except OrderError as exc:
            res.skipped.append(f"{s.symbol}: {exc}")
    bought: set[str] = set()
    for s in sigs:
        if s.side != "buy" or s.token in held or s.token in pending or s.token in bought:
            continue
        qty = math.floor(row.per_trade / s.close) if s.close > 0 else 0
        inst = db.get(Instrument, s.token)
        if qty < 1 or inst is None:
            res.skipped.append(f"{s.symbol}: price above the amount per trade")
            continue
        stop = (s.close * (1 - s.stop_pct / 100)).quantize(TWO) if s.stop_pct else None
        target = (s.close * (1 + s.target_pct / 100)).quantize(TWO) if s.target_pct else None
        try:
            paper_orders.place(
                db,
                user_id,
                inst,
                OrderRequest("buy", "CNC", "MARKET", qty, target=target, stop=stop, source="auto"),
                prices,
                now,
            )
            res.buys.append(f"{s.symbol} x{qty} ({s.strategy_id})")
            bought.add(s.token)
        except OrderError as exc:
            res.skipped.append(f"{s.symbol}: {exc}")
    row.last_run = last
    row.last_note = (f"{len(res.buys)} buys, {len(res.sells)} sells, {len(res.skipped)} skipped")[
        :200
    ]
    db.commit()
    return res
