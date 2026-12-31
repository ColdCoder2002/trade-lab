"""Plays one strategy through one past day (a simulator packet) and returns its trades.

One fixed rule set for every strategy:
- At each 5-minute close the strategy sees the closed candles and the levels of that moment
  (never later prices). A signal buys the ATM option (CE for up, PE for down) at the next
  minute's open, with slippage.
- One trade at a time; no new trade in the last 15 minutes before the 15:15 square-off.
- Lots: 1% of the capital at risk, where the risk is the option's drop if Nifty reaches the
  stop. Under one lot: one lot if that risks at most 1.5%, else skipped ("too_risky").
  From LIVE_FROM on: always LIVE_LOTS, what auto buy takes (owner 2026-12-31).
- Exit when Nifty reaches the stop or the target (both in one minute: the stop), or at 15:15.
  A gap past a level exits at that minute's open. Stop and 15:15 exits pay slippage.
- Option prices come from the simulator packet, so a trade here is what the Sim page shows.
- A pair (straddle / strangle) is played only on expiry days with recorded option prices (from
  Dec 2026): earlier days' estimated premiums are far too low on an expiry morning.
- Charges from the dated F&O tables; the result in rupees and in R (1R = the planned risk).
"""

from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from backend.fno.backtest.strategy import (
    TREND_DOWN,
    TREND_UP,
    Candle,
    Context,
    PairRule,
    Signal,
    Strategy,
    counter_trend,
    trend_sign,
)
from backend.fno.paper.charges import option_charges
from backend.fno.paper.matching import slip_price
from backend.fno.paper.types import Opt
from backend.fno.sim.day import SimDay
from backend.fno.sim.pricing import Minute
from backend.reference import fno as rates
from backend.services import series
from backend.services.series import Bar

BAR_S = 300
LAST_ENTRY_S = 15 * 60  # no new trade this close to the square-off
R_PLACES = Decimal("0.01")
LIVE_FROM = date(2027, 1, 1)
LIVE_LOTS = 2

Exit = Literal["STOP", "TARGET", "CLOSE"]


@dataclass(frozen=True)
class Rules:
    capital: Decimal = rates.OPENING_BALANCE
    risk_pct: Decimal = Decimal(1)
    max_risk_pct: Decimal = Decimal("1.5")  # one lot is still taken up to this risk
    slippage: Decimal = rates.SLIPPAGE


@dataclass(frozen=True)
class Trade:
    day: date
    side: Opt
    strike: int
    reason: str
    stop: Decimal  # Nifty
    target: Decimal  # Nifty
    entry_ts: int
    entry: Decimal  # option premium paid
    exit_ts: int
    exit: Decimal  # option premium received
    exit_kind: Exit
    lots: int
    qty: int
    risk: Decimal  # rupees lost at the stop (1R)
    charges: Decimal
    pnl: Decimal  # after charges
    r: Decimal
    expiry_day: bool
    source: str  # recorded / bhav / model (the packet's option prices)
    day_type: str = "FORMING"  # the day type when the signal came: TREND_UP, TREND_DOWN, RANGE
    early_trend: bool = False  # a breakout before the day type turned, on a day with a trend sign
    # a pair: the put's strike (`strike` is the call's; prices are the two added up, stop and
    # target the premium it was sold under and 0); 0 = a single option
    strike2: int = 0


@dataclass
class DayResult:
    trades: list[Trade] = field(default_factory=list)
    skipped: Counter[str] = field(default_factory=Counter)


@dataclass(frozen=True)
class _Open:
    token: str
    strike: int
    signal: Signal
    ts: int
    entry: Decimal
    lots: int
    qty: int
    risk: Decimal
    day_type: str = "FORMING"
    early_trend: bool = False


def _rs(paise: int) -> Decimal:
    return Decimal(paise) / 100


def _candle(b: Bar) -> Candle:
    return Candle(b.ts, _rs(b.o), _rs(b.h), _rs(b.low), _rs(b.c))


def _bars(rows: list[list[int]]) -> list[Bar]:
    return [Bar(r[0], r[1], r[2], r[3], r[4], r[5] if len(r) > 5 else 0) for r in rows]


def _levels_at(snaps: list[dict[str, Any]], t: int) -> tuple[dict[str, tuple[Decimal, ...]], str]:
    """The levels and day type as they stood at `t` (the packet keeps a snapshot per change)."""
    cur: dict[str, Any] | None = None
    for s in snaps:
        if s["at"] > t:
            break
        cur = s
    if cur is None:
        return {}, "Forming"
    out: dict[str, list[Decimal]] = {}
    for x in cur["levels"]:
        out.setdefault(x["kind"], []).append(Decimal(x["price"]))
    return {k: tuple(v) for k, v in out.items()}, cur["day"]["kind"]


def _enter(
    sd: SimDay, m: Minute, sig: Signal, chain: dict[tuple[int, Opt], str], step: int, rules: Rules
) -> _Open | str:
    """The new trade, or why it was skipped."""
    if not sig.valid_at(Decimal(str(m.o))):
        return "bad_levels"
    strike = round(m.o / step) * step
    token = chain.get((strike, sig.side))
    raw = sd.premium_at(token, m.ts, m.o) if token else None
    at_stop = sd.premium_at(token, m.ts, float(sig.stop)) if token else None
    if token is None or raw is None or at_stop is None:
        return "no_option"
    entry = slip_price(raw, True, rules.slippage)
    unit = entry - slip_price(at_stop, False, rules.slippage)
    if unit <= 0:
        return "no_risk"
    lot_risk = unit * sd.lot_size
    if sd.day >= LIVE_FROM:
        lots = LIVE_LOTS
    else:
        lots = int(rules.capital * rules.risk_pct / 100 // lot_risk)
    if lots == 0:
        if lot_risk > rules.capital * rules.max_risk_pct / 100:
            return "too_risky"
        lots = 1
    lots = min(lots, int(rules.capital // (entry * sd.lot_size)))
    if lots == 0:
        return "no_cash"
    qty = lots * sd.lot_size
    return _Open(token, strike, sig, m.ts, entry, lots, qty, unit * qty)


def _hit(m: Minute, pos: _Open, square_off: int) -> tuple[float, Exit] | None:
    """Where Nifty left the trade in this minute, if it did."""
    if m.ts >= square_off:
        return m.o, "CLOSE"
    stop, target = float(pos.signal.stop), float(pos.signal.target)
    if pos.signal.side == "CE":
        if m.o <= stop:
            return m.o, "STOP"
        if m.o >= target:
            return m.o, "TARGET"
        if m.low <= stop:
            return stop, "STOP"
        if m.h >= target:
            return target, "TARGET"
        return None
    if m.o >= stop:
        return m.o, "STOP"
    if m.o <= target:
        return m.o, "TARGET"
    if m.h >= stop:
        return stop, "STOP"
    if m.low <= target:
        return target, "TARGET"
    return None


def _close(
    sd: SimDay, pos: _Open, ts: int, spot: float, kind: Exit, rules: Rules, source: str
) -> Trade:
    raw = sd.premium_at(pos.token, ts, spot)
    if raw is None:  # cannot happen: the token was priced at entry
        raw = pos.entry
    price = raw if kind == "TARGET" else slip_price(raw, False, rules.slippage)
    charges = (
        option_charges("buy", pos.qty, pos.entry, sd.day).total
        + option_charges("sell", pos.qty, price, sd.day).total
    )
    pnl = (price - pos.entry) * pos.qty - charges
    return Trade(
        day=sd.day,
        side=pos.signal.side,
        strike=pos.strike,
        reason=pos.signal.reason,
        stop=pos.signal.stop,
        target=pos.signal.target,
        entry_ts=pos.ts,
        entry=pos.entry,
        exit_ts=ts,
        exit=price,
        exit_kind=kind,
        lots=pos.lots,
        qty=pos.qty,
        risk=pos.risk.quantize(R_PLACES, ROUND_HALF_UP),
        charges=charges,
        pnl=pnl.quantize(R_PLACES, ROUND_HALF_UP),
        r=(pnl / pos.risk).quantize(R_PLACES, ROUND_HALF_UP),
        expiry_day=sd.day == sd.expiry,
        source=source,
        day_type=pos.day_type,
        early_trend=pos.early_trend,
    )


PAIR_ENTRY_S = 5 * 60  # after the open: 09:20


def _run_pair(sd: SimDay, pair: PairRule, rules: Rules) -> DayResult:
    """One pair on the expiry day, looked at every minute; always LIVE_LOTS."""
    out = DayResult()
    p = sd.payload
    if sd.day != sd.expiry:
        return out
    if p.get("source") != "recorded":
        return out
    step, square_off = int(p["step"]), int(p["square_off_ts"])
    ms = [m for m in sd.minutes if m.ts >= sd.open_ts + PAIR_ENTRY_S]
    chain = {(o.strike, o.opt): t for t, o in sd.options.items()}
    atm = round(ms[0].o / step) * step if ms else 0
    ce, pe = chain.get((atm + pair.width, "CE")), chain.get((atm - pair.width, "PE"))

    def legs(m: Minute, spot: float) -> tuple[Decimal, Decimal] | None:
        if ce is None or pe is None:
            return None
        a, b = sd.premium_at(ce, m.ts, spot), sd.premium_at(pe, m.ts, spot)
        return None if a is None or b is None else (a, b)

    first = legs(ms[0], ms[0].o) if ms else None
    if first is None:
        out.skipped["no_option"] += 1
        return out
    bought = [slip_price(x, True, rules.slippage) for x in first]
    entry = peak = sum(bought, Decimal(0))
    kind: Exit = "CLOSE"
    now, last = first, ms[0]
    floor = pair.floor(entry, peak)
    for m in ms[1:]:
        now, last = legs(m, m.o) or now, m
        if m.ts >= square_off:
            break
        value = now[0] + now[1]
        peak = max(peak, value)
        floor = pair.floor(entry, peak)
        if value <= floor:
            kind = "TARGET" if value > entry else "STOP"
            break
    sold = [slip_price(x, False, rules.slippage) for x in now]
    price = sum(sold, Decimal(0))
    qty = LIVE_LOTS * sd.lot_size
    charges = sum((option_charges("buy", qty, x, sd.day).total for x in bought), Decimal(0)) + sum(
        (option_charges("sell", qty, x, sd.day).total for x in sold), Decimal(0)
    )
    pnl = (price - entry) * qty - charges
    risk = (entry - pair.floor(entry, entry)) * qty
    out.trades.append(
        Trade(
            day=sd.day,
            side="CE",
            strike=atm + pair.width,
            strike2=atm - pair.width,
            reason="",
            stop=floor.quantize(R_PLACES, ROUND_HALF_UP),
            target=Decimal(0),
            entry_ts=ms[0].ts,
            entry=entry,
            exit_ts=last.ts,
            exit=price,
            exit_kind=kind,
            lots=LIVE_LOTS,
            qty=qty,
            risk=risk.quantize(R_PLACES, ROUND_HALF_UP),
            charges=charges,
            pnl=pnl.quantize(R_PLACES, ROUND_HALF_UP),
            r=(pnl / risk).quantize(R_PLACES, ROUND_HALF_UP),
            expiry_day=True,
            source="recorded",
        )
    )
    return out


def run_day(sd: SimDay, strategy: Strategy, rules: Rules | None = None) -> DayResult:
    rules = rules or Rules()
    if strategy.pair is not None:
        return _run_pair(sd, strategy.pair, rules)
    p = sd.payload
    five = [_candle(b) for b in series.intraday(_bars(p["minutes"]), 5)]
    history = tuple(_candle(b) for b in _bars(p["history"]))
    step, square_off = int(p["step"]), int(p["square_off_ts"])
    source = str(p.get("source", "model"))
    chain = {(o.strike, o.opt): t for t, o in sd.options.items()}
    out = DayResult()
    pos: _Open | None = None
    closed = 0
    for m in sd.minutes:
        while closed < len(five) and five[closed].ts + BAR_S <= m.ts:
            closed += 1
        at_close = closed > 0 and five[closed - 1].ts + BAR_S == m.ts
        if pos is None and at_close and m.ts < square_off - LAST_ENTRY_S:
            levels, day_type = _levels_at(p["levels"], m.ts)
            ctx = Context(
                day=sd.day,
                now=m.ts,
                today=tuple(five[:closed]),
                history=history,
                levels=levels,
                day_type=day_type,
                expiry_day=sd.day == sd.expiry,
                trades_today=len(out.trades),
            )
            sig = strategy.decide(ctx)
            if sig is not None and counter_trend(sig, day_type):
                out.skipped["counter_trend"] += 1
            elif sig is not None:
                got = _enter(sd, m, sig, chain, step, rules)
                if isinstance(got, str):
                    out.skipped[got] += 1
                else:
                    early = strategy.kind == "breakout" and day_type not in (TREND_UP, TREND_DOWN)
                    pos = replace(got, day_type=day_type, early_trend=early and trend_sign(ctx))
        if pos is not None:
            hit = _hit(m, pos, square_off)
            if hit is not None:
                out.trades.append(_close(sd, pos, m.ts, hit[0], hit[1], rules, source))
                pos = None
    if pos is not None:  # session data ends before 15:15: out at the last close
        last = sd.minutes[-1]
        out.trades.append(_close(sd, pos, last.ts, last.c, "CLOSE", rules, source))
    return out
