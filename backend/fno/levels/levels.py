"""Price-action levels of one session from 5-minute candles: previous day high / low /
close, opening range, CPR + floor pivots, VWAP, swing highs / lows and round numbers.

Candles come in paise (only closed ones; the caller drops the forming candle) and levels
go out as Decimal rupees."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import ROUND_HALF_EVEN, Decimal
from zoneinfo import ZoneInfo

from backend.fno.levels.daytype import DayType, classify
from backend.services.series import Bar

IST = ZoneInfo("Asia/Kolkata")
OPEN = time(9, 15)
OR_END = time(9, 30)  # opening range: the first three 5-minute candles
OR_LAST = time(9, 25)
SWING_N = 2  # a swing high is above the 2 candles on each side
SWINGS_KEPT = 3  # the latest 3 swing highs and 3 swing lows
ROUND_STEP = 100  # points
ROUND_SPAN = 300  # round numbers within this many points of the price
# Placeholder until the step 4 backtest sets it: CPR narrower than this % of the pivot.
NARROW_CPR_PCT = Decimal("0.25")
PAISA = Decimal("0.01")


@dataclass(frozen=True)
class Level:
    kind: str  # PDH PDL PDC ORH ORL P TC BC R1 R2 S1 S2 VWAP SWING_H SWING_L ROUND
    price: Decimal


@dataclass(frozen=True)
class Hlc:
    high: int  # paise
    low: int
    close: int


@dataclass(frozen=True)
class Cpr:
    pivot: Decimal
    tc: Decimal  # top of the central range (always >= bc)
    bc: Decimal
    r1: Decimal
    r2: Decimal
    s1: Decimal
    s2: Decimal
    width_pct: Decimal  # (tc - bc) / pivot, in %
    narrow: bool


@dataclass(frozen=True)
class SessionLevels:
    session: date
    levels: list[Level]
    cpr: Cpr | None
    day: DayType


def rupees(paise: int | Decimal) -> Decimal:
    return (Decimal(paise) / 100).quantize(PAISA, ROUND_HALF_EVEN)


def ist(ts: int) -> datetime:
    return datetime.fromtimestamp(ts, IST)


def by_day(bars: Iterable[Bar]) -> dict[date, list[Bar]]:
    out: dict[date, list[Bar]] = {}
    for b in sorted(bars, key=lambda b: b.ts):
        out.setdefault(ist(b.ts).date(), []).append(b)
    return out


def hlc(bars: list[Bar]) -> Hlc | None:
    if not bars:
        return None
    return Hlc(max(b.h for b in bars), min(b.low for b in bars), bars[-1].c)


def opening_range(day: list[Bar]) -> tuple[int, int] | None:
    """(high, low) of 09:15-09:30 once its last candle (09:25) has closed."""
    first = [b for b in day if OPEN <= ist(b.ts).time() < OR_END]
    if not first or ist(first[-1].ts).time() != OR_LAST:
        return None
    return max(b.h for b in first), min(b.low for b in first)


def cpr(prev: Hlc) -> Cpr:
    h, low, c = Decimal(prev.high), Decimal(prev.low), Decimal(prev.close)
    p = (h + low + c) / 3
    bc = (h + low) / 2
    tc = 2 * p - bc
    tc, bc = max(tc, bc), min(tc, bc)
    width = ((tc - bc) / p * 100).quantize(Decimal("0.001"), ROUND_HALF_EVEN)
    return Cpr(
        pivot=rupees(p),
        tc=rupees(tc),
        bc=rupees(bc),
        r1=rupees(2 * p - low),
        r2=rupees(p + (h - low)),
        s1=rupees(2 * p - h),
        s2=rupees(p - (h - low)),
        width_pct=width,
        narrow=width < NARROW_CPR_PCT,
    )


def vwap(index: list[Bar], futures: list[Bar]) -> Decimal | None:
    """The index's VWAP for the session, weighted by the near future's volume (the index
    has none) candle by candle, so no futures premium creeps in."""
    vol = {b.ts: b.v for b in futures if b.v > 0}
    num = Decimal(0)
    den = 0
    for b in index:
        v = vol.get(b.ts)
        if v:
            num += Decimal(b.h + b.low + b.c) / 3 * v
            den += v
    return rupees(num / den) if den else None


def swings(bars: list[Bar], n: int = SWING_N) -> tuple[list[int], list[int]]:
    """Confirmed swing highs and lows (paise, oldest first): a candle whose high is above
    the n candles before it and not below the n after it (lows the other way round)."""
    highs: list[int] = []
    lows: list[int] = []
    for i in range(n, len(bars) - n):
        left, right = bars[i - n : i], bars[i + 1 : i + 1 + n]
        b = bars[i]
        if all(b.h > x.h for x in left) and all(b.h >= x.h for x in right):
            highs.append(b.h)
        if all(b.low < x.low for x in left) and all(b.low <= x.low for x in right):
            lows.append(b.low)
    return highs, lows


def round_numbers(price: int, step: int = ROUND_STEP, span: int = ROUND_SPAN) -> list[Decimal]:
    """Multiples of `step` points within `span` points of the price."""
    rs = Decimal(price) / 100
    lo = int((rs - span) // step + 1) * step
    return [Decimal(x) for x in range(lo, int(rs + span) + 1, step)]


def compute(
    index: list[Bar],
    futures: list[Bar],
    session: date,
    vix_change_pct: Decimal | None = None,
) -> SessionLevels:
    """Every level for `session` from closed candles of it and the days before."""
    days = by_day(index)
    today = days.get(session, [])
    before = [d for d in days if d < session]
    prev = hlc(days[before[-1]]) if before else None
    out: list[Level] = []
    if prev:
        out += [
            Level("PDH", rupees(prev.high)),
            Level("PDL", rupees(prev.low)),
            Level("PDC", rupees(prev.close)),
        ]
    piv = cpr(prev) if prev else None
    if piv:
        for kind in ("P", "TC", "BC", "R1", "R2", "S1", "S2"):
            out.append(Level(kind, getattr(piv, "pivot" if kind == "P" else kind.lower())))
    rng = opening_range(today)
    if rng:
        out += [Level("ORH", rupees(rng[0])), Level("ORL", rupees(rng[1]))]
    fut_today = by_day(futures).get(session, [])
    vw = vwap(today, fut_today)
    if vw is not None:
        out.append(Level("VWAP", vw))
    recent = [b for d in before[-1:] for b in days[d]] + today
    highs, lows = swings(recent)
    out += [Level("SWING_H", rupees(p)) for p in highs[-SWINGS_KEPT:]]
    out += [Level("SWING_L", rupees(p)) for p in lows[-SWINGS_KEPT:]]
    if recent:
        out += [Level("ROUND", p) for p in round_numbers(recent[-1].c)]
    after = [b.c for b in today if ist(b.ts).time() >= OR_END]
    day = classify(
        rng,
        after,
        (prev.high - prev.low) if prev else None,
        piv.narrow if piv else False,
        vix_change_pct,
    )
    return SessionLevels(session, out, piv, day)
