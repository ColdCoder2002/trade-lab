"""Live calls, the pure part: the strategy Context from live 5-minute candles (the same one the
backtest builds), safety checks, option stop / target premiums, lots, exits and the messages.

The rules match the backtest engine (backend/fno/backtest/engine.py): buy the ATM option of
the nearest expiry, one call at a time, Nifty's stop or target ends it (both in one minute =
stop), everything closes at 15:15, lots from 1% of the user's trading capital at risk.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal
from typing import Literal

from backend.fno.backtest.strategy import Candle, Context, Signal, Strategy, counter_trend
from backend.fno.levels import levels as lv
from backend.fno.paper.types import Opt
from backend.fno.pricing import bs
from backend.paper import clock
from backend.services.series import Bar

BAR_S = 300
HISTORY_SESSIONS = 2  # earlier sessions the strategies see (as in the simulator packet)
MAX_CALLS_A_DAY = 3
FIRST_CALL = time(9, 20)  # never in the first 5 minutes
LAST_CALL = time(14, 30)
VALID_S = 10 * 60  # a call can be taken for 10 minutes
MAX_ENTRY_PCT = Decimal(5)  # max entry price = the call's price + 5%
MAX_RISK_PCT = Decimal("1.5")  # one lot is still sent up to this risk
TICK = Decimal("0.05")
FRESH_S = 120  # a 5-minute close is acted on only this long after it

Exit = Literal["STOP", "TARGET", "CLOSE"]


def _rs(paise: int) -> Decimal:
    return Decimal(paise) / 100


def candle(b: Bar) -> Candle:
    return Candle(b.ts, _rs(b.o), _rs(b.h), _rs(b.low), _rs(b.c))


def closed(bars: Iterable[Bar], now: int) -> list[Bar]:
    return [b for b in bars if b.ts + BAR_S <= now]


def context(
    index5: list[Bar],
    fut5: list[Bar],
    session: date,
    close_ts: int,
    vix_change_pct: Decimal | None,
    expiry_day: bool,
    trades_today: int,
) -> Context | None:
    """What a strategy sees at the 5-minute close `close_ts`; None without today's candles."""
    bars = closed(index5, close_ts)
    days = lv.by_day(bars)
    today = days.get(session, [])
    if not today:
        return None
    before = [d for d in sorted(days) if d < session][-HISTORY_SESSIONS:]
    s = lv.compute(bars, closed(fut5, close_ts), session, vix_change_pct)
    levels: dict[str, list[Decimal]] = {}
    for x in s.levels:
        levels.setdefault(x.kind, []).append(x.price)
    return Context(
        day=session,
        now=close_ts,
        today=tuple(candle(b) for b in today),
        history=tuple(candle(b) for d in before for b in days[d]),
        levels={k: tuple(v) for k, v in levels.items()},
        day_type=s.day.kind,
        expiry_day=expiry_day,
        trades_today=trades_today,
    )


@dataclass(frozen=True)
class Pick:
    strategies: tuple[Strategy, ...]  # the first one owns the call; the rest agree
    signal: Signal


def pick(strategies: Iterable[Strategy], decide: dict[str, Context]) -> Pick | None:
    """The first switched-on strategy with a signal; others with a signal on the same side
    join it ("N strategies agree"); an opposite signal at the same close cancels the call."""
    hits: list[tuple[Strategy, Signal]] = []
    for s in strategies:
        ctx = decide.get(s.key)
        if ctx is None:
            continue
        sig = s.decide(ctx)
        if sig is not None and not counter_trend(sig, ctx.day_type):
            hits.append((s, sig))
    if not hits:
        return None
    first = hits[0][1]
    if any(sig.side != first.side for _, sig in hits):
        return None
    return Pick(tuple(s for s, _ in hits), first)


@dataclass(frozen=True)
class Hit:
    """One strategy's signal at a 5-minute close (watch signals: every strategy)."""

    strategy: Strategy
    signal: Signal
    skipped: bool  # against the day's trend: shown, never traded


def scan(strategies: Iterable[Strategy], ctxs: dict[str, Context], spot: Decimal) -> list[Hit]:
    """Every strategy's signal at this close whose stop and target fit the price now."""
    out: list[Hit] = []
    for s in strategies:
        ctx = ctxs.get(s.key)
        if ctx is None:
            continue
        sig = s.decide(ctx)
        if sig is not None and sig.valid_at(spot):
            out.append(Hit(s, sig, counter_trend(sig, ctx.day_type)))
    return out


def with_call(hits: list[Hit], picked: Pick) -> list[Hit]:
    """The call's own strategies lead their side (they may see one call fewer today)."""
    order = {s.key: i for i, s in enumerate(picked.strategies)}
    have = {h.strategy.key for h in hits}
    mine = [h for h in hits if h.strategy.key in order]
    mine += [Hit(s, picked.signal, False) for s in picked.strategies if s.key not in have]
    mine.sort(key=lambda h: order[h.strategy.key])
    return mine + [h for h in hits if h.strategy.key not in order]


def groups(hits: list[Hit]) -> list[tuple[Opt, bool, list[Hit]]]:
    """Hits by side and by taken / against the trend, in order of first appearance."""
    out: dict[tuple[Opt, bool], list[Hit]] = {}
    for h in hits:
        out.setdefault((h.signal.side, h.skipped), []).append(h)
    return [(side, skipped, group) for (side, skipped), group in out.items()]


def agreeing(hits: list[Hit], side: Opt) -> list[Hit]:
    """The strategies that agree with a call on `side` (taken ones only)."""
    return [h for h in hits if h.signal.side == side and not h.skipped]


def too_late_or_early(close_ts: int) -> bool:
    t = datetime.fromtimestamp(close_ts, clock.IST).time()
    return not FIRST_CALL <= t <= LAST_CALL


def atm(spot: Decimal, strikes: Iterable[Decimal]) -> Decimal | None:
    return min(strikes, key=lambda k: (abs(k - spot), k), default=None)


def to_tick(x: Decimal, up: bool = False) -> Decimal:
    """Round to the 0.05 tick (up = never below x); never below one tick."""
    steps = (x / TICK).to_integral_value(rounding=ROUND_CEILING if up else ROUND_HALF_UP)
    return max(steps * TICK, TICK)


@dataclass(frozen=True)
class Premiums:
    entry: Decimal
    max_entry: Decimal
    stop: Decimal  # premium if Nifty reaches the stop level
    target: Decimal  # premium if Nifty reaches the target level


def premiums(
    side: Opt,
    strike: Decimal,
    expiry: date,
    now: datetime,
    spot: Decimal,
    entry: Decimal,
    mid: Decimal,
    stop_level: Decimal,
    target_level: Decimal,
    rate: float,
) -> Premiums | None:
    """Option stop and target from the Nifty levels: Black-Scholes at the option's own IV
    (from the bid / ask middle), so they move with delta and gamma, not a straight line."""
    call = side == "CE"
    t = bs.years_to(expiry, now)
    iv = bs.implied_vol(float(mid), float(spot), float(strike), t, rate, call)
    if iv is None:
        return None

    def at(level: Decimal) -> Decimal:
        return Decimal(str(round(bs.price(float(level), float(strike), t, iv, rate, call), 4)))

    model_now = at(spot)
    # keep the market's own price: shift the model by the gap between it and the entry
    gap = entry - model_now
    stop = to_tick(at(stop_level) + gap)
    target = to_tick(at(target_level) + gap)
    if not stop < entry < target:
        return None
    return Premiums(entry, to_tick(entry * (100 + MAX_ENTRY_PCT) / 100, up=True), stop, target)


def lots(
    capital: Decimal, risk_pct: Decimal, entry: Decimal, stop: Decimal, lot_size: int, cash: Decimal
) -> tuple[int, str]:
    """Lots for one user (the backtest's rule) and, when zero, why."""
    lot_risk = (entry - stop) * lot_size
    if lot_risk <= 0:
        return 0, "no risk"
    n = int(capital * risk_pct / 100 // lot_risk)
    if n == 0:
        if lot_risk > capital * MAX_RISK_PCT / 100:
            return 0, "one lot risks more than 1.5%"
        n = 1
    n = min(n, int(cash // (entry * lot_size)))
    return (n, "") if n > 0 else (0, "not enough cash")


def hit(
    side: Opt, stop: Decimal, target: Decimal, o: Decimal, h: Decimal, low: Decimal
) -> tuple[Decimal, Exit] | None:
    """Where Nifty left the call in one minute (or one tick: o = h = low)."""
    if side == "CE":
        if o <= stop:
            return o, "STOP"
        if o >= target:
            return o, "TARGET"
        if low <= stop:
            return stop, "STOP"
        if h >= target:
            return target, "TARGET"
        return None
    if o >= stop:
        return o, "STOP"
    if o <= target:
        return o, "TARGET"
    if h >= stop:
        return stop, "STOP"
    if low <= target:
        return target, "TARGET"
    return None


def r_multiple(entry: Decimal, stop: Decimal, exit_price: Decimal) -> Decimal:
    risk = entry - stop
    return ((exit_price - entry) / risk).quantize(Decimal("0.01")) if risk > 0 else Decimal(0)


# ---------- messages (Telegram HTML) ----------


def hm(ts: int) -> str:
    return datetime.fromtimestamp(ts, clock.IST).strftime("%H:%M")


def money(x: Decimal) -> str:
    return f"{x:,.2f}".rstrip("0").rstrip(".") if x % 1 else f"{x:,.0f}"


@dataclass(frozen=True)
class CallText:
    symbol: str  # NIFTY 23 DEC 24500 CE
    side: Opt
    entry: Decimal
    max_entry: Decimal
    stop: Decimal
    target: Decimal
    stop_level: Decimal
    target_level: Decimal
    valid_till: int
    reason: str
    strategy: str
    agree: int  # other strategies that agree
    lots: int
    qty: int
    test: bool


def call_text(c: CallText) -> str:
    head = "🧪 <b>TEST</b> · " if c.test else ""
    arrow = "🟢" if c.side == "CE" else "🔴"
    agree = f" · {c.agree + 1} strategies agree" if c.agree else ""
    return (
        f"{head}{arrow} <b>BUY {c.symbol}</b>\n"
        f"Entry ₹{money(c.entry)} (max ₹{money(c.max_entry)})\n"
        f"Lots {c.lots} ({c.qty} qty)\n"
        f"SL ₹{money(c.stop)} · Nifty {money(c.stop_level)}\n"
        f"Target ₹{money(c.target)} · Nifty {money(c.target_level)}\n"
        f"Valid till {hm(c.valid_till)}\n"
        f"<i>{c.strategy}{agree}: {c.reason}</i>"
    )


EXIT_HEAD = {"TARGET": "🎯 Target hit", "STOP": "🛑 SL hit", "CLOSE": "⏱ Closed at 15:15"}


def exit_text(symbol: str, kind: str, price: Decimal, spot: Decimal, r: Decimal, test: bool) -> str:
    head = "🧪 TEST · " if test else ""
    sign = "+" if r > 0 else ""
    return (
        f"{head}<b>{EXIT_HEAD.get(kind, kind)}</b> · {symbol}\n"
        f"Exit ₹{money(price)} · Nifty {money(spot)} · {sign}{r}R"
    )
