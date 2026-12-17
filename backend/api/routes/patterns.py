"""Candlestick patterns: the catalog, each pattern's track record on a stock (for the Patterns
page and its chart), pattern marks for the pro chart, and today's screener."""

import time
from datetime import date, datetime, timedelta
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from backend.analytics.patterns import confirm_rules
from backend.analytics.patterns import edge as edge_rules
from backend.analytics.patterns.confirm import Values, count, passed
from backend.analytics.patterns.costs import coster
from backend.analytics.patterns.edge import Edge
from backend.analytics.patterns.library import BY_ID, PATTERNS, Pattern
from backend.analytics.patterns.rules import (
    ABOUT,
    AFTER,
    ALERTS,
    APPROACHES,
    MIN_TARGET_R,
    RULE,
    RULE_TEXT,
)
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import (
    Stats,
    Trade,
    after,
    backtest,
    scan,
    state,
)
from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, instrument
from backend.core.errors import ApiError
from backend.db.models import IndexMember, Instrument, Watchlist, WatchlistItem
from backend.integrations.angel import AngelClient
from backend.services import (
    backtests,
    candles,
    holidays,
    instruments,
    pattern_edges,
    pattern_scan,
    series,
)

router = APIRouter(prefix="/api/patterns")
IST = ZoneInfo("Asia/Kolkata")
MAX_OCCURRENCES = 3000


class PatternOut(BaseModel):
    id: str
    name: str
    side: str
    bars: int
    kind: str
    about: str
    shape: list[list[float]]


@router.get("", response_model=list[PatternOut])
def catalog(_: Found) -> list[PatternOut]:
    return [
        PatternOut(
            id=p.id,
            name=p.name,
            side=p.side,
            bars=p.bars,
            kind=p.kind,
            about=p.about,
            shape=[list(c) for c in p.shape],
        )
        for p in PATTERNS
    ]


class ChecksOut(BaseModel):
    """The 7 confirmations: pass / fail / no data (None) in the order volume, delivery,
    candle, trend, level, rsi, market, plus the measured values."""

    n: int
    ok: list[bool | None]
    volume: float | None = None
    delivery: float | None = None
    delivery_pct: float | None = None
    candle: float | None = None
    close: float | None = None
    dma: float | None = None
    level: float | None = None
    level_away: float | None = None
    rsi: float | None = None
    market: float | None = None


class LimitsOut(BaseModel):
    volume_x: float = confirm_rules.VOLUME_X
    delivery_x: float = confirm_rules.DELIVERY_X
    candle_x: float = confirm_rules.CANDLE_X
    level_pct: float = confirm_rules.LEVEL_PCT
    rsi_bull_max: float = confirm_rules.RSI_BULL_MAX
    rsi_bear_min: float = confirm_rules.RSI_BEAR_MIN
    market_days: int = confirm_rules.MARKET_N


def _checks(v: Values | None, side: str) -> ChecksOut | None:
    if v is None:
        return None
    return ChecksOut(n=count(v, side), ok=passed(v, side), **v.__dict__)


class BacktestIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)
    patterns: list[str] = Field(default_factory=list, max_length=80)  # empty = all
    years: Annotated[int, Field(ge=1, le=15)] = 5


class CandleOut(BaseModel):
    t: int
    o: float
    h: float
    l: float  # noqa: E741 (open / high / low / close)
    c: float


class TradeOut(BaseModel):
    entry_t: int
    entry: float
    exit_t: int
    exit: float
    ret: float  # % after charges and slippage
    gross: float  # % before them
    mfe: float
    mae: float
    outcome: str  # target / stop / trail / time / open
    stop: float | None
    target: float | None
    bars: int  # candles held
    days: int  # calendar days held


class ApproachHitOut(BaseModel):
    """One appearance under one approach: its trade, or why there is none."""

    trade: TradeOut | None = None
    skipped: str | None = None  # bearish / neutral / untriggered / gap / too_wide / too_close ...
    target_gap: float | None = None  # too_close: the target in R


class OccurrenceOut(BaseModel):
    pattern: str
    side: str
    start_t: int
    end_t: int
    after: float | None  # % close-to-close move AFTER candles later: up or down
    by: dict[str, ApproachHitOut]  # approach code -> its trade
    checks: ChecksOut | None = None


class ApproachOut(BaseModel):
    code: str
    name: str
    how: str
    alerts: bool  # Telegram alerts use this one


class StatOut(BaseModel):
    pattern: str
    name: str
    side: str
    seen: int
    trades: int  # closed (stop or target hit)
    wins: int
    losses: int
    open: int  # still running
    win_rate: float | None
    avg_ret: float | None
    avg_win: float | None
    avg_loss: float | None
    best: float | None
    worst: float | None
    avg_bars: float | None
    profit_factor: float | None
    targets: int
    stops: int
    trails: int
    time_exits: int
    not_taken: dict[str, int]  # reason -> count
    up_after: int  # appearances followed by a rise over AFTER candles
    down_after: int


class TodayOut(BaseModel):
    pattern: str
    name: str
    side: str
    state: str
    end_t: int  # the candle that completed it
    broke_t: int | None = None  # triggered: the next candle, which broke out of it


class BacktestOut(BaseModel):
    symbol: str
    name: str
    as_of: date | None
    years: int
    candles: list[CandleOut]
    occurrences: list[OccurrenceOut]
    stats: dict[str, list[StatOut]]  # approach code -> each pattern's record
    today: list[TodayOut]  # patterns completed on the last two candles
    approaches: list[ApproachOut]
    rule: str = RULE_TEXT
    min_target_r: float = MIN_TARGET_R
    limits: LimitsOut = LimitsOut()


def _bars(bars: list[series.Bar]) -> Bars:
    return Bars(
        [b.o / 100 for b in bars],
        [b.h / 100 for b in bars],
        [b.low / 100 for b in bars],
        [b.c / 100 for b in bars],
    )


@router.post("/backtest", response_model=BacktestOut)
def pattern_backtest(body: BacktestIn, found: Found, db: Db, angel: Angel) -> BacktestOut:
    """How every chosen pattern did on this stock's daily candles."""
    user, session = found
    inst = instrument(db, body.symbol)
    if inst.kind != "EQ":
        raise ApiError(400, "not_a_stock", "Patterns are tested on stocks.")
    unknown = [p for p in body.patterns if p not in BY_ID]
    if unknown:
        raise ApiError(400, "unknown_pattern", f"Unknown pattern: {unknown[0]}")
    chosen = tuple(BY_ID[p] for p in body.patterns) if body.patterns else PATTERNS
    today = datetime.now(IST).date()
    with angel_errors(user, "patterns"):
        clients: list[AngelClient] = []

        def client() -> AngelClient:
            if not clients:
                clients.append(angel_client(angel, session))
            return clients[0]

        raw = backtests.load_bars(db, inst.token, "1D", client, today)
    if len(raw) < 30:
        raise ApiError(409, "not_enough_data", "Not enough daily candles for this stock yet.")
    cutoff = int(
        datetime.combine(
            today - timedelta(days=365 * body.years), datetime.min.time(), IST
        ).timestamp()
    )
    first = next((i for i, b in enumerate(raw) if b.ts >= cutoff), 0)
    show = max(0, first - 20)  # a little context before the window on the chart
    b = _bars(raw)
    ts = [x.ts for x in raw]
    hits = scan(b, chosen, start=first)
    cost = coster(ts)
    runs = {code: backtest(b, s, chosen, cost=cost, hits=hits) for code, s in APPROACHES.items()}
    moves = {(h.pattern, h.end): after(b, h, AFTER) for h in hits}
    shown = hits[-MAX_OCCURRENCES:]
    conf = pattern_scan.confirmer(db, inst.token, raw, pattern_scan.market_closes(db))
    occ = []
    for h in shown:
        key = (h.pattern, h.end)
        by: dict[str, ApproachHitOut] = {}
        for code, res in runs.items():
            t = res.trades.get(key)
            by[code] = ApproachHitOut(
                trade=_trade_out(t, ts) if t else None,
                skipped=res.skips.get(key),
                target_gap=res.gaps.get(key),
            )
        occ.append(
            OccurrenceOut(
                pattern=h.pattern,
                side=h.side,
                start_t=ts[h.start],
                end_t=ts[h.end],
                after=_r(moves[key]),
                by=by,
                checks=_checks(conf.measure(h), h.side),
            )
        )
    stats: dict[str, list[StatOut]] = {
        code: _stats_out(chosen, res.stats, moves) for code, res in runs.items()
    }
    recent = scan(b, chosen, start=len(b) - 2)
    return BacktestOut(
        symbol=inst.symbol,
        name=inst.name,
        as_of=series.ist(raw[-1].ts).date(),
        years=body.years,
        candles=[
            CandleOut(t=x.ts, o=x.o / 100, h=x.h / 100, l=x.low / 100, c=x.c / 100)
            for x in raw[show:]
        ],
        occurrences=occ,
        stats=stats,
        today=[
            TodayOut(
                pattern=h.pattern,
                name=BY_ID[h.pattern].name,
                side=h.side,
                state=state(b, h),
                end_t=ts[h.end],
                broke_t=ts[h.end + 1] if state(b, h) == "triggered" else None,
            )
            for h in recent
        ],
        approaches=[
            ApproachOut(code=a.code, name=a.name, how=a.how, alerts=a.code == ALERTS) for a in ABOUT
        ],
    )


def _stats_out(
    chosen: tuple[Pattern, ...],
    stats: dict[str, Stats],
    moves: dict[tuple[str, int], float | None],
) -> list[StatOut]:
    out = []
    for pat in chosen:
        st = stats[pat.id]
        if not st.seen:
            continue
        s = st.summary(0.0)
        mv = [m for (pid, _), m in moves.items() if pid == pat.id and m is not None]
        out.append(
            StatOut(
                pattern=pat.id,
                name=pat.name,
                side=pat.side,
                seen=st.seen,
                trades=len(st.trades),
                wins=st.wins,
                losses=len(st.trades) - st.wins,
                open=len(st.open),
                win_rate=s["win_rate"],
                avg_ret=s["avg_ret"],
                avg_win=s["avg_win"],
                avg_loss=s["avg_loss"],
                best=s["best"],
                worst=s["worst"],
                avg_bars=s["avg_bars"],
                profit_factor=s["profit_factor"],
                targets=_count(st.trades, "target"),
                stops=_count(st.trades, "stop"),
                trails=_count(st.trades, "trail"),
                time_exits=_count(st.trades, "time"),
                not_taken=dict(st.skipped),
                up_after=sum(1 for m in mv if m > 0),
                down_after=sum(1 for m in mv if m < 0),
            )
        )
    out.sort(key=lambda x: (-x.seen, x.name))
    return out


def _count(trades: list[Trade], outcome: str) -> int:
    return sum(1 for t in trades if t.outcome == outcome)


def _r(v: float | None) -> float | None:
    return None if v is None else round(v, 2)


def _trade_out(t: Trade, ts: list[int]) -> TradeOut:
    return TradeOut(
        entry_t=ts[t.entry_i],
        entry=round(t.entry, 2),
        exit_t=ts[t.exit_i],
        exit=round(t.exit, 2),
        ret=round(t.net_pct, 2),
        gross=round(t.ret_pct, 2),
        mfe=round(t.mfe_pct, 2),
        mae=round(t.mae_pct, 2),
        outcome=t.outcome,
        stop=None if t.stop is None else round(t.stop, 2),
        target=None if t.target is None else round(t.target, 2),
        bars=t.bars_held,
        days=(ts[t.exit_i] - ts[t.entry_i]) // 86400,
    )


class EdgeOut(BaseModel):
    """A bullish pattern's record on one stock under the alert rule (B1), whole history."""

    pattern: str
    name: str
    rank: int | None  # 1..5: one of this stock's top patterns
    qualified: bool
    trades: int
    wins: int
    win_rate: float
    avg: float  # profit per trade, % after charges
    avg_win: float | None
    avg_loss: float | None
    profit_factor: float | None
    recent_trades: int  # last 5 years
    recent_avg: float | None
    beats: float | None  # vs the same rule after any day
    fails: list[str]  # few_trades / losing / low_pf / not_better_than_random / recent_weak


class EdgesOut(BaseModel):
    symbol: str
    updated: date | None  # when the weekly job last ran for it (None: not yet)
    since: date | None  # first candle of the history used
    baseline: float | None  # the rule after any day: % per trade after charges
    baseline_trades: int
    min_trades: int = edge_rules.MIN_TRADES
    min_profit_factor: float = edge_rules.MIN_PF
    min_recent: int = edge_rules.MIN_RECENT
    rows: list[EdgeOut]


def _edge_out(e: Edge) -> EdgeOut:
    return EdgeOut(
        pattern=e.pattern,
        name=BY_ID[e.pattern].name if e.pattern in BY_ID else e.pattern,
        rank=e.rank,
        qualified=e.qualified,
        trades=e.trades,
        wins=e.wins,
        win_rate=e.win_rate,
        avg=e.avg,
        avg_win=e.avg_win,
        avg_loss=e.avg_loss,
        profit_factor=e.profit_factor,
        recent_trades=e.recent_trades,
        recent_avg=e.recent_avg,
        beats=e.beats,
        fails=list(e.fails),
    )


@router.get("/edges", response_model=EdgesOut)
def stock_edges(symbol: str, _: Found, db: Db) -> EdgesOut:
    """This stock's top patterns (and why the others do not qualify), from the weekly job."""
    inst = instrument(db, symbol)
    got = pattern_edges.load(db, inst.token)
    if got is None:
        return EdgesOut(
            symbol=inst.symbol, updated=None, since=None, baseline=None, baseline_trades=0, rows=[]
        )
    e, row = got
    return EdgesOut(
        symbol=inst.symbol,
        updated=row.updated_at.astimezone(IST).date(),
        since=series.ist(row.first_ts).date(),
        baseline=e.baseline,
        baseline_trades=e.baseline_trades,
        rows=[_edge_out(x) for x in e.edges],
    )


class TodayRowOut(BaseModel):
    symbol: str
    name: str
    industry: str
    pattern: str
    pattern_name: str
    side: str
    state: str


class ScreenerOut(BaseModel):
    day: date | None
    rows: list[TodayRowOut]


@router.get("/today", response_model=ScreenerOut)
def screener(
    _: Found,
    db: Db,
    side: Literal["bull", "bear", "neutral"] | None = None,
    pattern: str | None = None,
) -> ScreenerOut:
    """Patterns the nightly scan found on the last board day (Nifty 500 and preloaded stocks)."""
    day = pattern_scan.latest_day(db)
    if day is None:
        return ScreenerOut(day=None, rows=[])
    rows = [
        TodayRowOut(
            symbol=inst.symbol,
            name=inst.name,
            industry=inst.industry,
            pattern=h.pattern,
            pattern_name=BY_ID[h.pattern].name,
            side=h.side,
            state=h.state,
        )
        for h, inst in pattern_scan.for_day(db, day)
        if h.pattern in BY_ID
        and (side is None or h.side == side)
        and (pattern is None or h.pattern == pattern)
    ]
    return ScreenerOut(day=day, rows=rows)


class MarkOut(BaseModel):
    t: int
    pattern: str
    name: str
    side: str
    after: float | None = None  # % move over the next AFTER candles
    trade: TradeOut | None = None  # the alert rule's (B1) trade on it (daily candles only)
    skipped: str | None = None  # why there is no trade
    target_gap: float | None = None  # too_close: the target in R
    record: bool = True  # False: a timeframe without a tested track record (not daily)


MarkInterval = Literal["15m", "1h", "2h", "4h", "1d", "1w", "1mo"]
MARK_BASE: dict[str, str] = {
    "15m": "15m",
    "1h": "1h",
    "2h": "1h",
    "4h": "1h",
    "1d": "1d",
    "1w": "1d",
    "1mo": "1d",
}


def _shaped(bars: list[series.Bar], interval: str) -> list[series.Bar]:
    if interval == "2h":
        return series.intraday(bars, 120)
    if interval == "4h":
        return series.intraday(bars, 240)
    if interval == "1w":
        return series.weekly(bars)
    if interval == "1mo":
        return series.monthly(bars)
    return bars


@router.get("/marks", response_model=list[MarkOut])
def marks(symbol: str, found: Found, db: Db, interval: MarkInterval = "1d") -> list[MarkOut]:
    """Patterns on the stored candles of the chart's timeframe (the last 520 candles). Only
    daily candles carry the alert rule's trade: the track record is tested on them alone."""
    inst = instrument(db, symbol)
    if interval != "1d":
        raw = _shaped(candles.load(db, inst.token, MARK_BASE[interval]) or [], interval)
        if len(raw) < 30:
            return []
        start = max(0, len(raw) - 520)
        win = raw[max(0, start - 60) :]
        wb = _bars(win)
        wts = [x.ts for x in win]
        return [
            MarkOut(
                t=wts[h.end],
                pattern=h.pattern,
                name=BY_ID[h.pattern].name,
                side=h.side,
                after=_r(after(wb, h, AFTER)),
                record=False,
            )
            for h in scan(wb, PATTERNS, start=len(win) - (len(raw) - start))
        ]
    bars = candles.load(db, inst.token, "1d") or []
    if len(bars) < 30:
        return []
    start = max(0, len(bars) - 520)
    window = bars[max(0, start - 60) :]
    b = _bars(window)
    offset = len(window) - (len(bars) - start)
    ts = [x.ts for x in window]
    res = backtest(b, RULE, PATTERNS, start=offset, cost=coster(ts))
    out = []
    for h in res.hits:
        key = (h.pattern, h.end)
        t = res.trades.get(key)
        out.append(
            MarkOut(
                t=ts[h.end],
                pattern=h.pattern,
                name=BY_ID[h.pattern].name,
                side=h.side,
                after=_r(after(b, h, AFTER)),
                trade=_trade_out(t, ts) if t else None,
                skipped=res.skips.get(key),
                target_gap=res.gaps.get(key),
            )
        )
    return out


class LiveRowOut(BaseModel):
    symbol: str
    name: str
    industry: str
    pattern: str
    pattern_name: str
    side: str
    state: str  # forming (today's open candle) / formed (today, closed) / confirmed / triggered
    day: date  # the scan day (triggered: the day it broke out)
    formed: date  # the day the pattern completed (triggered: the trading day before)
    cap: str  # large (Nifty 100) / mid (Midcap 150) / small (Smallcap 250) / "" (other)
    watch: bool  # in one of this user's watchlists
    checks: ChecksOut | None = None  # measured after the close; none while forming
    edge: EdgeOut | None = None  # one of this stock's top patterns (bullish, weekly job)
    tf: str = "1d"  # 1d: daily candles; 1w: weekly (day / formed: the week's first session)


class MiniBarOut(BaseModel):
    t: date
    o: float
    h: float
    low: float
    c: float


class LiveOut(BaseModel):
    market_open: bool
    days: list[date]  # scanned sessions, newest first (today first when it was checked live)
    rows: list[LiveRowOut]
    watch_outside: int = 0  # this user's watchlist stocks the scan does not cover
    mini: dict[str, list[MiniBarOut]] = {}  # symbol -> last daily candles, for the row's chart
    mini_week: dict[str, list[MiniBarOut]] = {}  # symbol -> last weekly candles (weekly rows)
    limits: LimitsOut = LimitsOut()


MINI_BARS = 6


def _mini(db: Db, tokens: dict[str, str], weekly: bool = False) -> dict[str, list[MiniBarOut]]:
    """The last few stored daily (or weekly) candles of each listed stock, from the nightly
    scan's tail."""
    tail = pattern_scan.tails(db, list(set(tokens.values())))
    out: dict[str, list[MiniBarOut]] = {}
    for symbol, token in tokens.items():
        bars = tail.get(token, [])
        bars = (series.weekly(bars) if weekly else bars)[-MINI_BARS:]
        out[symbol] = [
            MiniBarOut(
                t=datetime.fromtimestamp(b.ts, IST).date(),
                o=b.o / 100,
                h=b.h / 100,
                low=b.low / 100,
                c=b.c / 100,
            )
            for b in bars
        ]
    return out


CAP_INDICES = {
    "NIFTY50": "large",
    "NIFTYNXT50": "large",
    "NIFTYMID150": "mid",
    "NIFTYSML250": "small",
}


# index membership changes a few times a year: read once a day per process (egress)
_DAILY: dict[str, tuple[date, Any]] = {}


def _caps(db: Db) -> dict[str, str]:
    today = _now().date()
    hit = _DAILY.get("caps")
    if hit is None or hit[0] != today:
        rows = db.execute(
            select(IndexMember.token, IndexMember.index_symbol).where(
                IndexMember.index_symbol.in_(list(CAP_INDICES))
            )
        )
        hit = (today, {token: CAP_INDICES[idx] for token, idx in rows})
        _DAILY["caps"] = hit
    return dict(hit[1])


def _universe(db: Db, today: date) -> list[Instrument]:
    """The Nifty 500 (read once a day; the objects are only read, never changed)."""
    hit = _DAILY.get("n500")
    if hit is None or hit[0] != today:
        hit = (today, instruments.members(db, "NIFTY500"))
        _DAILY["n500"] = hit
    return list(hit[1])


def _watched(db: Db, user_id: int) -> set[str]:
    return set(
        db.scalars(
            select(WatchlistItem.token)
            .join(Watchlist, Watchlist.id == WatchlistItem.watchlist_id)
            .where(Watchlist.user_id == user_id)
        )
    )


SESSION_END_MIN = 15 * 60 + 30


def _now() -> datetime:
    return datetime.now(IST)


_live_cache: dict[str, tuple[float, list[tuple[Instrument, str, str]]]] = {}
LIVE_TTL = 60.0  # seconds: the forming scan quotes all of the Nifty 500


@router.get("/live", response_model=LiveOut)
def live(found: Found, db: Db, angel: Angel) -> LiveOut:
    """Candle patterns across the Nifty 500: forming on today's candle (from live quotes, while
    the nightly scan has not run) plus what the last 3 nightly scans found."""
    user, session = found
    now = _now()
    today = now.date()
    minute = now.hour * 60 + now.minute
    days = pattern_scan.recent_days(db, 3)
    trading = holidays.is_trading_day(today) and minute >= series.SESSION_START_MIN
    market_open = trading and minute < SESSION_END_MIN
    rows: list[LiveRowOut] = []
    tokens: dict[str, str] = {}
    caps = _caps(db)
    watched = _watched(db, user.id)
    if trading and (not days or days[0] < today):
        key = f"{user.id}:{today}"
        hit = _live_cache.get(key)
        if hit and time.monotonic() - hit[0] < LIVE_TTL:
            found_now = hit[1]
        else:
            insts = _universe(db, today)
            tail = pattern_scan.tails(db, [i.token for i in insts])
            with angel_errors(user, "patterns_live"):
                found_now = pattern_scan.forming(angel_client(angel, session), insts, tail, now)
            _live_cache.clear()
            _live_cache[key] = (time.monotonic(), found_now)
        state_now = "forming" if market_open else "formed"
        rows += [
            LiveRowOut(
                symbol=i.symbol,
                name=i.name,
                industry=i.industry,
                pattern=p,
                pattern_name=BY_ID[p].name,
                side=side,
                state=state_now,
                day=today,
                formed=today,
                cap=caps.get(i.token, ""),
                watch=i.token in watched,
            )
            for i, p, side in sorted(found_now, key=lambda x: (x[0].symbol, x[1]))
            if p in BY_ID
        ]
        tokens |= {i.symbol: i.token for i, p, _ in found_now if p in BY_ID}
        days = [today, *days[:2]]
    hits = [(h, inst) for h, inst in pattern_scan.for_days(db, days) if h.pattern in BY_ID]
    tokens |= {inst.symbol: inst.token for _, inst in hits}
    rows += [
        LiveRowOut(
            symbol=inst.symbol,
            name=inst.name,
            industry=inst.industry,
            pattern=h.pattern,
            pattern_name=BY_ID[h.pattern].name,
            side=h.side,
            state=h.state,
            day=h.day,
            formed=holidays.previous_trading_day(h.day) if h.state == "triggered" else h.day,
            cap=caps.get(inst.token, ""),
            watch=inst.token in watched,
            checks=_checks(Values.loads(h.checks), h.side),
        )
        for h, inst in hits
    ]
    week_hits = [
        (h, inst)
        for h, inst in pattern_scan.for_weeks(db, pattern_scan.recent_weeks(db))
        if h.pattern in BY_ID
    ]
    weekly_tokens = {inst.symbol: inst.token for _, inst in week_hits}
    rows += [
        LiveRowOut(
            symbol=inst.symbol,
            name=inst.name,
            industry=inst.industry,
            pattern=h.pattern,
            pattern_name=BY_ID[h.pattern].name,
            side=h.side,
            state=h.state,
            day=h.week,
            formed=h.formed,
            cap=caps.get(inst.token, ""),
            watch=inst.token in watched,
            tf="1w",
        )
        for h, inst in week_hits
    ]
    top = pattern_edges.tops(db, tokens.values())
    for r in rows:
        if r.tf != "1d":
            continue
        e = top.get(tokens.get(r.symbol, ""), {}).get(r.pattern)
        if e is not None and r.side == "bull":
            r.edge = _edge_out(e)
    scanned = set(
        db.scalars(select(IndexMember.token).where(IndexMember.index_symbol == "NIFTY500"))
    )
    return LiveOut(
        market_open=market_open,
        days=days,
        rows=rows,
        watch_outside=len(watched - scanned),
        mini=_mini(db, tokens),
        mini_week=_mini(db, weekly_tokens, weekly=True),
    )
