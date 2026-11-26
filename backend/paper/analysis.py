"""Portfolio analysis of delivery (CNC) paper trades: value vs invested per day, XIRR against
NIFTY 50 with the same cash flows, and tax loss harvesting. Pure: prices come in as functions."""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from backend.analytics.tax.compute import fy_start, is_long_term
from backend.reference.tax import CAPITAL_GAINS, CESS_PCT

ZERO = Decimal(0)
PAISA = Decimal("0.01")
Close = Callable[[str, date], Decimal | None]


def rs(v: Decimal) -> Decimal:
    return v.quantize(PAISA, ROUND_HALF_UP)


@dataclass(frozen=True)
class Flow:
    day: date
    token: str
    side: str  # buy / sell
    qty: int
    price: Decimal
    charges: Decimal

    @property
    def cash(self) -> Decimal:
        """Money out (negative) for a buy, money in for a sell, after charges."""
        gross = self.price * self.qty
        return -(gross + self.charges) if self.side == "buy" else gross - self.charges


@dataclass
class Lot:
    qty: int
    price: Decimal
    day: date


@dataclass(frozen=True)
class Realized:
    token: str
    day: date
    gain: Decimal
    long: bool


@dataclass(frozen=True)
class Point:
    day: date
    invested: Decimal
    value: Decimal


@dataclass
class Replay:
    points: list[Point] = field(default_factory=list)
    lots: dict[str, list[Lot]] = field(default_factory=dict)
    realized: list[Realized] = field(default_factory=list)
    held: dict[date, dict[str, int]] = field(
        default_factory=dict
    )  # shares per token after each day


@dataclass(frozen=True)
class Tick:
    ts: int
    invested: Decimal
    value: Decimal


def _apply(lots: dict[str, list[Lot]], f: Flow, out: list[Realized]) -> None:
    book = lots.setdefault(f.token, [])
    if f.side == "buy":
        book.append(Lot(f.qty, f.price, f.day))
        return
    left = f.qty
    while left and book:
        lot = book[0]
        take = min(left, lot.qty)
        out.append(
            Realized(f.token, f.day, (f.price - lot.price) * take, is_long_term(lot.day, f.day))
        )
        lot.qty -= take
        left -= take
        if not lot.qty:
            book.pop(0)


def replay(flows: list[Flow], days: list[date], close: Close) -> Replay:
    """FIFO lots day by day; each day's value uses that day's close (cost when none is known)."""
    r = Replay()
    by_day: dict[date, list[Flow]] = defaultdict(list)
    for f in flows:
        by_day[f.day].append(f)
    done: set[date] = set()
    for d in days:
        for f in by_day.get(d, []):
            _apply(r.lots, f, r.realized)
        done.add(d)
        invested = value = ZERO
        for token, book in r.lots.items():
            px = close(token, d)
            for lot in book:
                invested += lot.price * lot.qty
                value += (px if px is not None else lot.price) * lot.qty
        if invested or r.points:
            r.points.append(Point(d, rs(invested), rs(value)))
            r.held[d] = {t: sum(lot.qty for lot in b) for t, b in r.lots.items() if b}
    # Trades on days outside `days` (should not happen) still count for the lots.
    for d, fs in sorted(by_day.items()):
        if d not in done:
            for f in fs:
                _apply(r.lots, f, r.realized)
    for t in [t for t, b in r.lots.items() if not b]:
        del r.lots[t]
    return r


def xirr(cash: list[tuple[date, Decimal]]) -> Decimal | None:
    """Annual rate (%) that makes the dated cash flows sum to zero; None without a sign change."""
    if not cash or not any(c < 0 for _, c in cash) or not any(c > 0 for _, c in cash):
        return None
    t0 = min(d for d, _ in cash)
    pts = [((d - t0).days / 365.0, float(c)) for d, c in cash]

    def npv(rate: float) -> float:
        return float(sum(c / (1.0 + rate) ** t for t, c in pts))

    lo, hi = -0.9999, 100.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid)
        if f_lo * f_mid <= 0:
            hi = mid
        else:
            lo, f_lo = mid, f_mid
    return Decimal(str(round((lo + hi) / 2 * 100, 2)))


def mirror(
    flows: list[Flow], bench: Callable[[date], Decimal | None], as_of: date
) -> list[tuple[date, Decimal]]:
    """The same money put into (and taken out of) the benchmark on the same days."""
    units = ZERO
    out: list[tuple[date, Decimal]] = []
    for f in flows:
        px = bench(f.day)
        if not px:
            continue
        if f.side == "buy":
            units += -f.cash / px
            out.append((f.day, f.cash))
        else:
            sold = min(units, f.cash / px)
            units -= sold
            out.append((f.day, sold * px))
    end = bench(as_of)
    if end and units > 0:
        out.append((as_of, units * end))
    return out


def absolute_pct(cash: list[tuple[date, Decimal]]) -> Decimal | None:
    """Simple return of the flows: (money back + value) / money put in - 1."""
    put = -sum((c for _, c in cash if c < 0), ZERO)
    back = sum((c for _, c in cash if c > 0), ZERO)
    return rs((back / put - 1) * 100) if put else None


@dataclass(frozen=True)
class Harvest:
    token: str
    qty: int
    short_loss: Decimal  # unrealised loss on lots held 12 months or less (positive number)
    long_loss: Decimal


@dataclass(frozen=True)
class HarvestPlan:
    fy: int
    stcg: Decimal  # realised this financial year (net)
    ltcg: Decimal
    rows: list[Harvest]
    saving: Decimal  # estimated tax saved by selling every row now


def harvest(r: Replay, close: Close, today: date) -> HarvestPlan:
    fy = fy_start(today)
    stcg = sum((x.gain for x in r.realized if not x.long and fy_start(x.day) == fy), ZERO)
    ltcg = sum((x.gain for x in r.realized if x.long and fy_start(x.day) == fy), ZERO)
    rows: list[Harvest] = []
    for token, book in r.lots.items():
        px = close(token, today)
        if px is None:
            continue
        s = lg = ZERO
        for lot in book:
            loss = (lot.price - px) * lot.qty
            if loss <= 0:
                continue
            if is_long_term(lot.day, today):
                lg += loss
            else:
                s += loss
        if s or lg:
            rows.append(Harvest(token, sum(lot.qty for lot in book), rs(s), rs(lg)))
    rows.sort(key=lambda h: -(h.short_loss + h.long_loss))
    rules = CAPITAL_GAINS.at(today)
    exemption = CAPITAL_GAINS.at(date(fy + 1, 3, 31)).ltcg_exemption
    # Short-term losses offset short-term gains, then long-term; long-term losses only long-term.
    short = sum((h.short_loss for h in rows), ZERO)
    long_ = sum((h.long_loss for h in rows), ZERO)
    st_cut = min(short, max(stcg, ZERO))
    lt_gain = max(ltcg, ZERO)
    lt_cut = min(long_ + (short - st_cut), lt_gain)
    # Only long-term gains above the yearly exemption are taxed.
    lt_taxed_before = max(lt_gain - exemption, ZERO)
    lt_taxed_after = max(lt_gain - lt_cut - exemption, ZERO)
    tax = st_cut * rules.stcg_pct / 100 + (lt_taxed_before - lt_taxed_after) * rules.ltcg_pct / 100
    saving = rs(tax * (1 + CESS_PCT / 100))
    return HarvestPlan(fy, rs(stcg), rs(ltcg), rows, saving)


Bars = Callable[[str, date], list[tuple[int, Decimal]]]


def intraday(r: Replay, days: list[date], bars: Bars, close: Close) -> list[Tick]:
    """Holdings value through each session in `days` from intraday candles (ts, close).

    Shares are the day's closing holdings; a stock without a candle yet uses its last close.
    """
    invested = {p.day: p.invested for p in r.points}
    out: list[Tick] = []
    for d in days:
        held = r.held.get(d)
        if not held:
            continue
        series = {t: bars(t, d) for t in held}
        last: dict[str, Decimal | None] = {}
        for t in held:
            prev = close(t, d - timedelta(days=1))
            last[t] = prev if prev is not None else close(t, d)
        stamps = sorted({ts for rows in series.values() for ts, _ in rows})
        pos = dict.fromkeys(held, 0)
        for ts in stamps:
            for t, rows in series.items():
                while pos[t] < len(rows) and rows[pos[t]][0] <= ts:
                    last[t] = rows[pos[t]][1]
                    pos[t] += 1
            value = sum(((last[t] or ZERO) * q for t, q in held.items()), ZERO)
            out.append(Tick(ts, invested[d], rs(value)))
    return out
