"""One past day packed for the simulator, from stored series only (no Angel calls).

Built once per day and kept in fno_sim_days (zlib JSON, ~30-60 KB); the same packet goes to
the browser, which replays it, and to SimPrices, which fills the simulator wallet from it.

Options: days we recorded (since Dec 2026) use the real contracts; each premium follows the
real 5-minute closes (the volatility that gives each close, eased minute by minute). Older
days with an NSE bhavcopy stored use its real expiry, lot size and, per strike, the volatility
that gives the real open at 09:15 and the real close at 15:29, eased between, kept inside the
day's real high / low; open interest moves straight from yesterday's to today's. Anything
else is estimated: Black-Scholes with India VIX as the volatility, labelled "estimated".
"""

import json
import math
import time
import zlib
from bisect import bisect_right
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from itertools import pairwise
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoContract, FnoSeries, FnoSimDay, utcnow
from backend.fno import config
from backend.fno.bhav import smile
from backend.fno.bhav import store as bhav_store
from backend.fno.bhav.smile import Smile
from backend.fno.data import points
from backend.fno.levels import levels as lv
from backend.fno.paper.types import Opt, Px
from backend.fno.pricing import bs
from backend.fno.sim import contracts as sc
from backend.fno.sim.pricing import Minute, option_minute, premium, spot_at, years
from backend.paper import clock
from backend.services import holidays, series
from backend.services.series import Bar

VERSION = 4
CLOSE_WINDOW_S = 1800  # NSE's closing price: the average of the last 30 minutes
MIN_MINUTES = 300  # a full session has 375; fewer = special / broken day
STRIKES_AROUND = 10  # strikes beyond the day's low / high on each side
HISTORY_SESSIONS = 2  # earlier sessions on the chart (and for the levels)
LOOKBACK_DAYS = 12  # calendar days searched for those sessions
BAR_S = 300
DEFAULT_IV = 0.15  # only if India VIX has no candle at all that day
U = config.UNDERLYINGS[0]


class SimDayMissingError(Exception):
    """No full session stored for that day; the message is shown to the user."""


# ---------- stored series ----------


def _row(db: Session, token: str, interval: str) -> FnoSeries | None:
    return db.get(FnoSeries, (token, interval))


def _window(db: Session, token: str, interval: str, start: int, end: int) -> list[Bar]:
    row = _row(db, token, interval)
    return series.decode_window(row.data, start, end) if row else []


def _oi(db: Session, token: str, interval: str) -> list[points.Point]:
    row = _row(db, token, interval)
    return points.decode(row.oi) if row and row.oi else []


def _ist_day(ts: int) -> int:
    return (ts + 19800) // 86400  # days since 1970 in IST


_DAYS: tuple[float, list[date]] | None = None
DAYS_CACHE_S = 600


def _full_days(db: Session) -> set[date]:
    """Days with a full index session in the 1-minute series (drops Muhurat, drill and
    broken days)."""
    row = _row(db, U.index_token, "1m")
    if row is None:
        return set()
    count: dict[int, int] = {}
    for ts in series.timestamps(row.data):
        k = _ist_day(ts)
        count[k] = count.get(k, 0) + 1
    return {date(1970, 1, 1) + timedelta(days=k) for k, n in count.items() if n >= MIN_MINUTES}


def days(db: Session, today: date) -> list[date]:
    """Days with a Nifty session stored, before today (oldest first): India VIX's daily
    candles (a tiny series, same sessions), then weekdays up to the newest index minute."""
    global _DAYS
    if _DAYS and time.monotonic() - _DAYS[0] < DAYS_CACHE_S:
        found = _DAYS[1]
    else:
        vix = _row(db, config.VIX_TOKEN, "1d")
        found = sorted({clock.ist_day(ts) for ts in series.timestamps(vix.data)} if vix else set())
        last_ts = db.scalar(
            select(FnoSeries.last_ts).where(
                FnoSeries.token == U.index_token, FnoSeries.interval == "1m"
            )
        )
        if last_ts is not None:
            d = (found[-1] if found else clock.ist_day(last_ts)) + timedelta(days=1)
            while d <= clock.ist_day(last_ts):
                if holidays.is_trading_day(d):
                    found.append(d)
                d += timedelta(days=1)
        full = _full_days(db)
        found = [d for d in found if d in full]
        _DAYS = (time.monotonic(), found)
    return [d for d in found if d < today]


def packed_days(db: Session, today: date) -> list[date]:
    """Days already packed at this version, before today (oldest first). The nightly job
    (scripts/fno_packets.py) packs every day once, so the page never reads the long series."""
    q = (
        select(FnoSimDay.day)
        .where(FnoSimDay.version == VERSION, FnoSimDay.day < today)
        .order_by(FnoSimDay.day)
    )
    return list(db.scalars(q))


def real_from(db: Session) -> date | None:
    """The first day with recorded option prices."""
    q = (
        select(FnoSeries.first_ts)
        .join(FnoContract, FnoContract.token == FnoSeries.token)
        .where(FnoSeries.interval == "5m", FnoContract.kind.in_(("CE", "PE")))
    )
    firsts = [t for t in db.scalars(q) if t is not None]
    return clock.ist_day(min(firsts)) if firsts else None


# ---------- building ----------


def _rs(paise: int) -> float:
    return paise / 100


def _bars(xs: list[Bar], vol: bool = False) -> list[list[int]]:
    return [[b.ts, b.o, b.h, b.low, b.c, *([b.v] if vol else [])] for b in xs]


def _last_sessions(bars: list[Bar], n: int) -> list[Bar]:
    keep = sorted({_ist_day(b.ts) for b in bars})[-n:]
    return [b for b in bars if _ist_day(b.ts) in keep]


def _vix_iv(vix: list[Bar], ts: int, fallback: float) -> float:
    """India VIX at `ts` as a volatility (14.5 -> 0.145), eased from open to close per candle."""
    i = bisect_right([b.ts for b in vix], ts) - 1
    if i < 0:
        return fallback
    b = vix[i]
    if ts >= b.ts + BAR_S:
        return _rs(b.c) / 100
    frac = (ts - b.ts) / BAR_S
    return (b.o + (b.c - b.o) * frac) / 10000


def _ease(anchors: list[tuple[int, float]], at: int) -> float:
    if at <= anchors[0][0]:
        return anchors[0][1]
    if at >= anchors[-1][0]:
        return anchors[-1][1]
    i = bisect_right([a for a, _ in anchors], at)
    (t0, v0), (t1, v1) = anchors[i - 1], anchors[i]
    return v0 + (v1 - v0) * (at - t0) / (t1 - t0)


def _spot_before(minutes: list[Bar], ts: int) -> float | None:
    """The index close of the last minute that ended by `ts`."""
    i = bisect_right([m.ts for m in minutes], ts - 60) - 1
    return _rs(minutes[i].c) if i >= 0 else None


@dataclass(frozen=True)
class _Real:
    token: str
    symbol: str
    strike: int
    opt: Opt
    expiry: date
    lot_size: int
    bars: list[Bar]
    before: list[Bar]


def _recorded(db: Session, kinds: tuple[str, ...], interval: str, a: int, b: int) -> list[Any]:
    """Recorded contracts of these kinds whose series overlap [a, b)."""
    q = (
        select(FnoContract, FnoSeries)
        .join(FnoSeries, FnoSeries.token == FnoContract.token)
        .where(
            FnoContract.underlying == U.key,
            FnoContract.kind.in_(kinds),
            FnoSeries.interval == interval,
            FnoSeries.first_ts < b,
            FnoSeries.last_ts >= a,
        )
    )
    return list(db.execute(q).all())


def _real_options(db: Session, day: date, a: int, b: int) -> tuple[date | None, list[_Real]]:
    rows = [(c, s) for c, s in _recorded(db, ("CE", "PE"), "5m", a, b) if c.expiry >= day]
    out: list[_Real] = []
    for c, s in rows:
        bars = series.decode_window(s.data, a, b)
        if bars and c.strike is not None:
            before = series.decode_window(s.data, a - LOOKBACK_DAYS * 86400, a)
            out.append(
                _Real(c.token, c.symbol, int(c.strike), c.kind, c.expiry, c.lot_size, bars, before)
            )
    if not out:
        return None, []
    expiry = min(r.expiry for r in out)
    return expiry, [r for r in out if r.expiry == expiry]


def _future(db: Session, day: date, a: int, b: int) -> dict[str, Any] | None:
    rows = [(c, s) for c, s in _recorded(db, ("FUT",), "1m", a, b) if c.expiry >= day]
    if not rows:
        return None
    c, s = min(rows, key=lambda r: r[0].expiry)
    bars = series.decode_window(s.data, a, b)
    if not bars:
        return None
    before = series.decode_window(s.data, a - LOOKBACK_DAYS * 86400, a)
    five = _window(db, c.token, "5m", a, b)
    return {
        "token": c.token,
        "symbol": c.symbol,
        "expiry": c.expiry.isoformat(),
        "prev": before[-1].c if before else None,
        "minutes": _bars(bars, vol=True),
        "five": _bars(five, vol=True),
    }


def _lot_and_step(db: Session, real: list[_Real]) -> tuple[int, int]:
    q = (
        select(FnoContract)
        .where(FnoContract.underlying == U.key, FnoContract.kind.in_(("CE", "PE")))
        .order_by(FnoContract.expiry)
        .limit(400)
    )
    rows = list(db.scalars(q))
    if not rows and not real:
        raise SimDayMissingError("F&O contracts are not loaded yet.")
    lot = real[0].lot_size if real else rows[0].lot_size
    strikes = sorted(
        {int(r.strike) for r in rows if r.strike is not None and r.expiry == rows[0].expiry}
    )
    gaps = [b - a for a, b in pairwise(strikes) if b > a]
    return lot, (min(gaps) if gaps else 50)


def _levels(
    history: list[Bar],
    today5: list[Bar],
    fut5: list[Bar],
    day: date,
    vix: list[Bar],
    vix_prev: int | None,
    open_ts: int,
    close_ts: int,
) -> list[dict[str, Any]]:
    """Levels and day type as they stood at each 5-minute close (only when they changed)."""
    out: list[dict[str, Any]] = []
    last: str | None = None
    for t in range(open_ts, close_ts + 1, BAR_S):
        closed = [b for b in today5 if b.ts + BAR_S <= t]
        fut = [b for b in fut5 if b.ts + BAR_S <= t]
        vx = [b for b in vix if b.ts + BAR_S <= t]
        pct = Decimal(vx[-1].c - vix_prev) * 100 / Decimal(vix_prev) if vx and vix_prev else None
        s = lv.compute(
            history + closed, fut, day, pct.quantize(Decimal("0.01")) if pct is not None else None
        )
        item = {
            "session": s.session.isoformat(),
            "levels": [{"kind": x.kind, "price": str(x.price)} for x in s.levels],
            "cpr": {"width_pct": str(s.cpr.width_pct), "narrow": s.cpr.narrow} if s.cpr else None,
            "day": {"kind": s.day.kind, "reasons": list(s.day.reasons)},
        }
        key = json.dumps(item, sort_keys=True)
        if key != last:
            out.append({"at": t, **item})
            last = key
    return out


def _bhav_step(rec: dict[str, Any]) -> int:
    strikes = sorted({int(o[0]) for o in rec["opts"]})
    gaps = [b - a for a, b in pairwise(strikes) if b > a]
    return min(gaps) if gaps else 50


@dataclass(frozen=True)
class _DayFit:
    """A bhav day's chain at 09:15 and at 15:15: one volatility curve each plus the forward
    basis (backend.fno.bhav.smile), so every strike hangs together as in a real chain."""

    open: Smile
    close: Smile
    basis_o: float  # forward minus spot, index points
    basis_c: float
    spot_o: float
    spot_c: float
    t_o: float
    t_c: float
    end: int  # index of the 15:15 minute


def _tail(bars: list[Bar], bar_s: int) -> list[Bar]:
    """The last half hour of a session: NSE's closing prices are its averages."""
    return [x for x in bars if x.ts >= bars[-1].ts + bar_s - CLOSE_WINDOW_S]


def _curve(
    opts: list[Any], spot: float, t: float, rate: float, col: int
) -> tuple[Smile | None, float]:
    b = smile.basis(opts, spot, t, rate, col)
    return smile.smile(opts, spot + b, t, rate, col), b


def _day_fit(
    bh: dict[str, Any],
    yday: dict[str, Any] | None,
    minutes: list[Bar],
    history: list[Bar],
    expiry: date,
    rate: float,
) -> _DayFit | None:
    """Close: today's closing prices at 15:15 against Nifty's last-half-hour average. Open:
    yesterday's closing curve (same expiry) moved to 09:15; NSE's open prints are the day's
    first trades, often minutes late or stale, so they are only the fallback."""
    tail = _tail(minutes, 60)
    mid = tail[len(tail) // 2]
    spot_c = sum(_rs(m.c) for m in tail) / len(tail)
    t_c = years(expiry, mid.ts)
    close, basis_c = _curve(bh["opts"], spot_c, t_c, rate, 5)
    first = minutes[0]
    spot_o, t_o = _rs(first.o), years(expiry, first.ts)
    opened: Smile | None = None
    basis_o = basis_c
    if yday is not None and yday["expiry"] == bh["expiry"] and history:
        ytail = _tail(history, BAR_S)
        ymid = ytail[len(ytail) // 2]
        y_spot = sum(_rs(x.c) for x in ytail) / len(ytail)
        opened, basis_o = _curve(yday["opts"], y_spot, years(expiry, ymid.ts + 150), rate, 5)
    if opened is None:
        opened, basis_o = _curve(bh["opts"], spot_o, t_o, rate, 2)
    opened, close = opened or close, close or opened
    if opened is None or close is None:
        return None
    return _DayFit(opened, close, basis_o, basis_c, spot_o, spot_c, t_o, t_c, minutes.index(mid))


def _anchor_ivs(
    curve: Smile, basis: float, spot: float, t: float, rate: float, strikes: list[int]
) -> dict[tuple[int, str], float]:
    """Each side's volatility at one anchor, on plain spot (the basis folded in, so pricing
    stays Black-Scholes on Nifty). Prices first, kept in chain order (a call never dearer than
    the one below it, a put never dearer than the one above: steep wings on an expiry day can
    break that), then turned back into volatilities."""
    fwd = spot + basis
    out: dict[tuple[int, str], float] = {}
    for opt, order in (("CE", strikes), ("PE", strikes[::-1])):
        call = opt == "CE"
        cap = math.inf
        for k in order:
            vol = curve.iv(k, fwd)
            cap = min(bs.price(fwd, k, t, vol, rate, call), cap)
            got = bs.implied_vol(cap, spot, k, t, rate, call)
            out[(k, opt)] = min(max(got if got is not None else vol, smile.IV_FLOOR), smile.IV_CAP)
    return out


def _traded(row: list[Any] | None) -> bool:
    return row is not None and min(row[2:6]) > 0


def _bhav_option(
    row: list[Any] | None, iv_o: float, iv_c: float, ts: list[float], end: int, slots: int
) -> dict[str, Any]:
    """Volatility per minute from the day's two curves (eased 09:15 -> 15:15) and open interest
    per 5-minute slot eased from yesterday's to today's. NSE's high / low are no bounds: their
    times are unknown and holding a price at one froze it for hours (measured: no gain)."""
    # total variance (vol^2 x time) moves in a straight line: easing the volatility itself
    # blows up on an expiry day, where 15 minutes before the end wings need a huge volatility
    w_o, w_c = iv_o * iv_o * ts[0], iv_c * iv_c * ts[end]
    ivs = []
    for i, t in enumerate(ts):
        w = w_o + (w_c - w_o) * min(i / max(end, 1), 1)
        ivs.append(
            round(min(max(math.sqrt(max(w, 0) / max(t, 1e-9)), smile.IV_FLOOR), smile.IV_CAP), 4)
        )
    out: dict[str, Any] = {"iv": ivs}
    if row is not None and _traded(row):
        oi, doi = row[6], row[7]
        start = max(oi - doi, 0)
        out["oi"] = [round(start + (oi - start) * (k + 1) / slots) for k in range(slots)]
    return out


def build(db: Session, day: date) -> dict[str, Any]:
    """The day's packet (see the module note)."""
    s = clock.session(day)
    a, b = s.open, s.close
    minutes = _window(db, U.index_token, "1m", a, b)
    if len(minutes) < MIN_MINUTES:
        raise SimDayMissingError(f"No full Nifty session is stored for {day:%d %b %Y}.")
    back = a - LOOKBACK_DAYS * 86400
    history = _last_sessions(_window(db, U.index_token, "5m", back, a), HISTORY_SESSIONS)
    today5 = _window(db, U.index_token, "5m", a, b)
    vix = _window(db, config.VIX_TOKEN, "5m", a, b)
    vix_before = _window(db, config.VIX_TOKEN, "5m", back, a)
    vix_prev = vix_before[-1].c if vix_before else None
    spot_prev = history[-1].c if history else None
    rate = config.RISK_FREE_RATE

    real_expiry, real = _real_options(db, day, a, b)
    known = set(days(db, date.max))
    last_known = max(known) if known else day

    def trading(d: date) -> bool:
        return d in known if d <= last_known else holidays.is_trading_day(d)

    bh = None if real else bhav_store.get(db, day)
    if bh is not None:
        expiry, lot, step = date.fromisoformat(bh["expiry"]), int(bh["lot"]), _bhav_step(bh)
    else:
        expiry = real_expiry or sc.weekly_expiry(day, trading)
        lot, step = _lot_and_step(db, real)
    rows = {(int(x[0]), f"{x[1]}E"): x for x in bh["opts"]} if bh else {}
    yday = bhav_store.before(db, day) if bh else None
    yday_close = (
        {(int(x[0]), f"{x[1]}E"): x[5] for x in yday["opts"] if x[5] > 0}
        if yday and bh and yday["expiry"] == bh["expiry"]
        else {}
    )
    n_slots = len(range(a, b, BAR_S))
    day_fit = _day_fit(bh, yday, minutes, history, expiry, rate) if bh else None
    fallback = _rs(vix_prev) / 100 if vix_prev else DEFAULT_IV
    est_iv = [round(_vix_iv(vix, m.ts, fallback), 4) for m in minutes]

    lo = math.floor(_rs(min(m.low for m in minutes)) / step) * step - STRIKES_AROUND * step
    hi = math.ceil(_rs(max(m.h for m in minutes)) / step) * step + STRIKES_AROUND * step
    by_key = {(r.strike, r.opt): r for r in real}
    prev_ts = history[-1].ts + BAR_S - 60 if history else None  # last minute of the day before
    options: list[dict[str, Any]] = []
    ks = list(range(lo, hi + 1, step))
    t_min = [years(expiry, m.ts) for m in minutes]
    at_o = at_c = {}
    if day_fit is not None:
        f = day_fit
        at_o = _anchor_ivs(f.open, f.basis_o, f.spot_o, f.t_o, rate, ks)
        at_c = _anchor_ivs(f.close, f.basis_c, f.spot_c, f.t_c, rate, ks)
    for strike in ks:
        for opt in ("CE", "PE"):
            call = opt == "CE"
            r = by_key.get((strike, opt))
            prev: int | None = None
            if prev_ts is not None and spot_prev is not None and vix_prev is not None:
                p = premium(
                    _rs(spot_prev), strike, expiry, prev_ts, _rs(vix_prev) / 100, rate, call
                )
                prev = int(p * 100)
            if r is None:
                row = rows.get((strike, opt))
                fit = (
                    _bhav_option(
                        row,
                        at_o[(strike, opt)],
                        at_c[(strike, opt)],
                        t_min,
                        day_fit.end,
                        n_slots,
                    )
                    if day_fit is not None
                    else None
                )
                y = yday_close.get((strike, opt))
                options.append(
                    {
                        "token": sc.synth_token(expiry, strike, opt),
                        "symbol": sc.symbol(U.key, expiry, strike, opt),
                        "strike": strike,
                        "opt": opt,
                        "real": False,
                        "prev": round(y * 100) if y is not None else prev,
                        "iv": None,
                        "oi": None,
                        **(fit or {}),
                    }
                )
                continue
            anchors: list[tuple[int, float]] = []
            for x in r.bars:
                end = x.ts + BAR_S
                spot = _spot_before(minutes, end)
                if spot is None:
                    continue
                iv = bs.implied_vol(
                    _rs(x.c), spot, strike, bs.years_to(expiry, _utc(end - 60)), rate, call
                )
                if iv is not None:
                    anchors.append((end, iv))
            oi_pts = dict(_oi(db, r.token, "5m"))
            slots = range(a, b, BAR_S)
            oi_list: list[int] = []
            held = 0
            for t in slots:
                held = oi_pts.get(t, held)
                oi_list.append(held)
            options.append(
                {
                    "token": r.token,
                    "symbol": r.symbol,
                    "strike": strike,
                    "opt": opt,
                    "real": True,
                    "prev": r.before[-1].c if r.before else prev,
                    "iv": [round(_ease(anchors, m.ts + 60), 4) for m in minutes]
                    if anchors
                    else None,
                    "oi": oi_list,
                }
            )

    fut = _future(db, day, a, b)
    return {
        "v": VERSION,
        "day": day.isoformat(),
        "underlying": U.key,
        "label": U.label,
        "index_token": U.index_token,
        "vix_token": config.VIX_TOKEN,
        "rate": rate,
        "open_ts": a,
        "close_ts": b,
        "square_off_ts": s.square_off,
        "expiry": expiry.isoformat(),
        "lot_size": lot,
        "step": step,
        "estimated": not real,
        "source": "recorded" if real else "bhav" if bh else "model",
        "spot_prev": spot_prev,
        "minutes": _bars(minutes),
        "history": _bars(history, vol=True),
        "vix_prev": vix_prev,
        "vix": _bars(vix),
        "future": fut,
        "iv": est_iv,
        "options": options,
        "levels": _levels(
            history,
            today5,
            [Bar(*x) for x in fut["five"]] if fut else [],
            day,
            vix,
            vix_prev,
            a,
            b,
        ),
    }


def _utc(ts: int) -> datetime:
    return datetime.fromtimestamp(ts, UTC)


# ---------- the packet in use ----------


@dataclass(frozen=True)
class SimOption:
    token: str
    symbol: str
    strike: int
    opt: Opt
    real: bool
    iv: list[float | None] | None


class SimDay:
    """The packet with the prices the engine needs."""

    def __init__(self, payload: dict[str, Any]) -> None:
        self.payload = payload
        self.day = date.fromisoformat(payload["day"])
        self.expiry = date.fromisoformat(payload["expiry"])
        self.lot_size = int(payload["lot_size"])
        self.rate = float(payload["rate"])
        self.open_ts = int(payload["open_ts"])
        self.close_ts = int(payload["close_ts"])
        self.minutes = [
            Minute(m[0], _rs(m[1]), _rs(m[2]), _rs(m[3]), _rs(m[4])) for m in payload["minutes"]
        ]
        self._starts = [m.ts for m in self.minutes]
        self.iv = [float(x) for x in payload["iv"]]
        self.options = {
            o["token"]: SimOption(
                o["token"],
                o["symbol"],
                int(o["strike"]),
                o["opt"],
                bool(o["real"]),
                o["iv"],
            )
            for o in payload["options"]
        }

    def _minute(self, ts: int) -> int:
        """Index of the minute holding `ts` (the last one before it across a gap)."""
        return max(bisect_right(self._starts, ts) - 1, 0)

    def _iv(self, o: SimOption, i: int) -> float:
        own = o.iv[i] if o.iv is not None else None
        return own if own is not None else self.iv[i]

    def price(self, token: str, ts: int) -> Decimal | None:
        m = self.minutes[self._minute(ts)]
        return self.premium_at(token, ts, spot_at(m, ts - m.ts))

    def premium_at(self, token: str, ts: int, spot: float) -> Decimal | None:
        """The option's premium had Nifty stood at `spot` in the minute holding `ts`."""
        o = self.options.get(token)
        if o is None:
            return None
        i = self._minute(ts)
        m = self.minutes[i]
        return premium(spot, o.strike, self.expiry, m.ts, self._iv(o, i), self.rate, o.opt == "CE")

    def minute_bars(self, token: str, start: int, end: int) -> list[Px]:
        """The option's finished minutes that end in (start, end]."""
        o = self.options.get(token)
        if o is None:
            return []
        out: list[Px] = []
        for i, m in enumerate(self.minutes):
            if start < m.ts + 60 <= end:
                out.append(
                    option_minute(
                        m, o.strike, self.expiry, self._iv(o, i), self.rate, o.opt == "CE"
                    )
                )
        return out

    def spot_close(self) -> Decimal:
        return Decimal(str(self.minutes[-1].c))


# ---------- cache ----------

_MEMO: dict[date, SimDay] = {}
MEMO_DAYS = 6


def pack(payload: dict[str, Any]) -> bytes:
    return zlib.compress(json.dumps(payload, separators=(",", ":")).encode(), 9)


def load(db: Session, day: date) -> SimDay:
    """The day's packet: from memory, else fno_sim_days, else built now and saved."""
    hit = _MEMO.get(day)
    if hit is not None:
        return hit
    row = db.get(FnoSimDay, day)
    if row is not None and row.version == VERSION:
        payload = json.loads(zlib.decompress(row.payload))
    else:
        payload = build(db, day)
        if row is None:
            row = FnoSimDay(day=day, version=VERSION, payload=pack(payload), built_at=utcnow())
            db.add(row)
        else:
            row.version, row.payload, row.built_at = VERSION, pack(payload), utcnow()
        db.commit()
    sd = SimDay(payload)
    if len(_MEMO) >= MEMO_DAYS:
        _MEMO.pop(next(iter(_MEMO)))
    _MEMO[day] = sd
    return sd


def clear_memo() -> None:
    global _DAYS
    _MEMO.clear()
    _DAYS = None
