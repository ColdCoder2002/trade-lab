"""The backtest loop. For every candle:

1. fill the pending order at this candle's open (gap aware, with slippage)
2. check the open position's stop / target inside the candle
3. move trailing / breakeven stops using this candle (after the check)
4. read the strategy signal at the close (decided with data up to this candle only)
5. equity = cash + position marked at the close

Signals come from the whole series so indicators warm up before `start`, but trades
happen only inside [start, end).
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from backend.analytics import indicators as ind
from backend.analytics.backtest import fills, sizing, trailing
from backend.analytics.backtest.charges import Charges, order_charges, paise
from backend.analytics.backtest.settings import Settings
from backend.analytics.backtest.types import (
    Candle,
    EquityPoint,
    ExitReason,
    Intrabar,
    RunResult,
    Side,
    Trade,
)
from backend.analytics.strategy.risk import (
    AtrTrail,
    IndicatorExitTrail,
    IndicatorLevelTrail,
    Stop,
)
from backend.reference.charges import Product
from backend.reference.session import SESSIONS

IST = timedelta(hours=5, minutes=30)
ZERO = Decimal(0)


def ist_day(ts: int) -> date:
    return (datetime.fromtimestamp(ts, UTC) + IST).date()


def _d(v: float) -> Decimal:
    return Decimal(repr(v))


class _Series:
    """Indicator values the engine needs, computed once per run."""

    def __init__(self, candles: list[Candle]) -> None:
        self.h = [float(c.high) for c in candles]
        self.lo = [float(c.low) for c in candles]
        self.c = [float(c.close) for c in candles]
        self._cache: dict[tuple[object, ...], ind.Series] = {}

    def atr(self, n: int) -> ind.Series:
        key = ("atr", n)
        if key not in self._cache:
            self._cache[key] = ind.atr(self.h, self.lo, self.c, n)
        return self._cache[key]

    def ma(self, kind: str, n: int) -> ind.Series:
        key = (kind, n)
        if key not in self._cache:
            self._cache[key] = ind.ema(self.c, n) if kind == "ema" else ind.sma_n(self.c, n)
        return self._cache[key]

    def level(self, rule: IndicatorLevelTrail) -> ind.Series:
        key = (rule.level, rule.period, rule.mult)
        if key not in self._cache:
            if rule.level == "supertrend":
                st = ind.supertrend(self.h, self.lo, self.c, rule.period, rule.mult)
                self._cache[key] = st.line
            else:
                self._cache[key] = ind.psar(self.h, self.lo, self.c)
        return self._cache[key]


@dataclass
class _Position:
    side: Side
    qty: int
    entry_price: Decimal
    entry_ts: int
    entry_i: int
    entry_day: date
    stop: Decimal | None
    stop_moved: bool
    target: Decimal | None
    trail: trailing.TrailState
    entry_charges: Charges

    @property
    def sign(self) -> int:
        return 1 if self.side == "long" else -1


class Engine:
    def __init__(
        self,
        candles: list[Candle],
        settings: Settings,
        side: Side,
        product: Product,
        intrabar: Intrabar | None = None,
    ) -> None:
        if side == "short" and product != "MIS":
            raise ValueError("short trades are intraday (MIS) only")
        self.candles = candles
        self.s = settings
        self.side = side
        self.product = product
        self.intrabar = intrabar
        self.ind = _Series(candles)
        self.slip = ZERO if settings.accuracy == "fast" else settings.slippage_pct / 100
        self.days = [ist_day(c.ts) for c in candles]

    # ---- helpers ----

    def _charges(self, opening: bool, qty: int, price: Decimal, day: date) -> Charges:
        buying = (self.side == "long") == opening
        return order_charges(
            self.s.profile, self.product, "buy" if buying else "sell", qty, price, day
        )

    def _distance(self, rule: Stop, price: Decimal, i: int) -> Decimal | None:
        if rule.kind == "pct":
            return price * _d(rule.value) / 100
        if rule.kind == "points":
            return _d(rule.value)
        atr = self.ind.atr(rule.atr_period)[i] if i >= 0 else None
        return None if atr is None else _d(rule.value) * _d(atr)

    def _level(self, rule: Stop | None, price: Decimal, sign: int, i: int) -> Decimal | None:
        if rule is None:
            return None
        dist = self._distance(rule, price, i)
        return None if dist is None else paise(price + sign * dist)

    def _minute(self, ts: int) -> int:
        t = datetime.fromtimestamp(ts, UTC) + IST
        return t.hour * 60 + t.minute

    def _square_off_min(self, day: date) -> int:
        return SESSIONS.at(day).square_off

    # ---- the loop ----

    def run(
        self, entries: list[bool], exits: list[bool], start: int = 0, end: int | None = None
    ) -> RunResult:
        n = len(self.candles)
        if len(entries) != n or len(exits) != n:
            raise ValueError("signals must have one value per candle")
        end = n if end is None else min(end, n)
        s, out = self.s, RunResult(capital=self.s.capital)
        cash = s.capital
        pos: _Position | None = None
        pending: ExitReason | str | None = None  # "ENTER" or an exit reason
        signal_day: date | None = None
        blocked_until = -1
        intraday = self.product == "MIS"
        sign = 1 if self.side == "long" else -1

        def close(
            p: _Position, i: int, price: Decimal, reason: ExitReason, fill: fills.Fill | None = None
        ) -> None:
            nonlocal cash, pos, blocked_until
            bar = self.candles[i]
            ch = self._charges(False, p.qty, price, self.days[i])
            cash += p.sign * p.qty * price - ch.total
            alt = None
            if fill is not None and fill.alt_price is not None:
                alt = (fill.alt_price - p.entry_price) * p.qty * p.sign
            out.trades.append(
                Trade(
                    side=p.side,
                    entry_ts=p.entry_ts,
                    entry_price=p.entry_price,
                    exit_ts=bar.ts,
                    exit_price=price,
                    qty=p.qty,
                    exit_reason=reason,
                    gross_pnl=(price - p.entry_price) * p.qty * p.sign,
                    charges=p.entry_charges + ch,
                    bars_held=i - p.entry_i,
                    ambiguous=fill.ambiguous if fill else False,
                    alt_gross_pnl=alt,
                    initial_stop=p.trail.initial_stop,
                    stop=p.stop,
                    target=p.target,
                    best_price=p.trail.peak,
                    gap=fill.gap if fill else False,
                )
            )
            if fill is not None and fill.ambiguous:
                out.ambiguous += 1
            if fill is not None and fill.by_intrabar:
                out.resolved_by_intrabar += 1
            if reason in ("SL", "TRAILING_SL") and s.cooldown_bars:
                blocked_until = i + s.cooldown_bars
            pos = None

        for i in range(start, end):
            bar = self.candles[i]
            day = self.days[i]
            minute = self._minute(bar.ts)
            entered_now = False

            # intraday: flat from the square-off time
            if intraday and pos is not None and minute >= self._square_off_min(day):
                close(pos, i, fills.slipped(bar.open, pos.side, self.slip, True), "SQUAREOFF")
                pending = None

            # 1. pending order at the open
            if pending == "ENTER" and pos is None:
                late = intraday and (day != signal_day or minute >= self._square_off_min(day))
                if not late:
                    pos = self._open(i, bar, cash, sign)
                    if pos is not None:
                        cash -= pos.sign * pos.qty * pos.entry_price + pos.entry_charges.total
                        entered_now = True
            elif pending not in (None, "ENTER") and pos is not None:
                price = fills.slipped(bar.open, pos.side, self.slip, closing=True)
                close(pos, i, price, pending)  # type: ignore[arg-type]
            pending = None

            # 2. stop / target inside the bar
            if pos is not None:
                finer = self.intrabar(bar) if self.intrabar and s.accuracy == "precise" else None
                got = fills.check(
                    bar,
                    pos.side,
                    pos.stop,
                    pos.target,
                    accuracy=s.accuracy,
                    same_bar=s.same_bar,
                    slip=self.slip,
                    entered_at_open=entered_now,
                    finer=finer,
                )
                if got is not None:
                    reason: ExitReason = (
                        "TARGET"
                        if got.hit == "target"
                        else "TRAILING_SL"
                        if pos.stop_moved
                        else "SL"
                    )
                    close(pos, i, got.price, reason, got)

            # 3. move the stop with this bar
            if pos is not None:
                self._trail(pos, i, bar)

            # 4. signals at the close
            if i < end - 1:
                if pos is not None:
                    pending = self._exit_signal(pos, i, bar, exits)
                elif (
                    entries[i]
                    and i > blocked_until
                    and (not intraday or minute < self._square_off_min(day))
                ):
                    pending, signal_day = "ENTER", day

            # intraday: last bar of the session closes the position
            if intraday and pos is not None and (i == end - 1 or self.days[i + 1] != day):
                close(pos, i, bar.close, "SQUAREOFF")
                pending = None

            mark = ZERO if pos is None else pos.sign * pos.qty * bar.close
            out.equity.append(EquityPoint(bar.ts, cash + mark, pos is not None))

        if pos is not None:
            last = self.candles[end - 1]
            out.trades.append(
                Trade(
                    side=pos.side,
                    entry_ts=pos.entry_ts,
                    entry_price=pos.entry_price,
                    exit_ts=last.ts,
                    exit_price=last.close,
                    qty=pos.qty,
                    exit_reason="END_OF_DATA",
                    gross_pnl=(last.close - pos.entry_price) * pos.qty * pos.sign,
                    charges=pos.entry_charges,
                    bars_held=end - 1 - pos.entry_i,
                    is_open=True,
                    initial_stop=pos.trail.initial_stop,
                    stop=pos.stop,
                    target=pos.target,
                    best_price=pos.trail.peak,
                )
            )
        return out

    def _open(self, i: int, bar: Candle, cash: Decimal, sign: int) -> _Position | None:
        s = self.s
        price = fills.slipped(bar.open, self.side, self.slip, closing=False)
        stop = self._level(s.stop_loss, price, -sign, i - 1)
        target = self._level(s.target, price, sign, i - 1)
        equity = cash  # flat when entering, so cash is the equity

        def cost(q: int) -> Decimal:
            return price * q + self._charges(True, q, price, self.days[i]).total

        qty = sizing.quantity(
            s.sizing,
            price=price,
            stop=stop,
            capital=s.capital,
            equity=equity,
            cash=cash,
            cost_of=cost,
        )
        if qty <= 0:
            return None
        return _Position(
            side=self.side,
            qty=qty,
            entry_price=price,
            entry_ts=bar.ts,
            entry_i=i,
            entry_day=self.days[i],
            stop=stop,
            stop_moved=False,
            target=target,
            trail=trailing.TrailState(self.side, price, stop, price),
            entry_charges=self._charges(True, qty, price, self.days[i]),
        )

    def _trail(self, pos: _Position, i: int, bar: Candle) -> None:
        s = self.s
        rule = s.trailing
        basis = rule.basis if rule is not None else "high"
        pos.trail.update_peak(bar, basis)
        new = None
        if rule is not None:
            atr = self.ind.atr(rule.atr_period)[i] if isinstance(rule, AtrTrail) else None
            level = self.ind.level(rule)[i] if isinstance(rule, IndicatorLevelTrail) else None
            new = trailing.candidate(rule, pos.trail, atr=atr, level=level, close=bar.close)
        if s.breakeven is not None:
            per_share = pos.entry_charges.total * 2 / pos.qty
            new = trailing.tighter(
                pos.side, new, trailing.breakeven_stop(s.breakeven, pos.trail, per_share)
            )
        moved = trailing.tighter(pos.side, pos.stop, new)
        if moved != pos.stop:
            pos.stop, pos.stop_moved = moved, True

    def _exit_signal(
        self, pos: _Position, i: int, bar: Candle, exits: list[bool]
    ) -> ExitReason | None:
        s = self.s
        rule = s.trailing
        if isinstance(rule, IndicatorExitTrail) and pos.trail.gain_pct() >= _d(rule.activation_pct):
            ma = self.ind.ma(rule.ma, rule.period)[i]
            if ma is not None and (bar.close - _d(ma)) * pos.sign < 0:
                return "TRAILING_SL"
        if exits[i]:
            return "SIGNAL"
        if s.max_hold_bars is not None and i - pos.entry_i >= s.max_hold_bars:
            return "TIME"
        return None


def run(
    candles: list[Candle],
    entries: list[bool],
    exits: list[bool],
    settings: Settings,
    side: Side = "long",
    product: Product = "CNC",
    *,
    start: int = 0,
    end: int | None = None,
    intrabar: Intrabar | None = None,
) -> RunResult:
    return Engine(candles, settings, side, product, intrabar).run(entries, exits, start, end)
