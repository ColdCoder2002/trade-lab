"""Candlestick patterns: the catalog, each pattern's track record on a stock (for the Patterns
page and its chart), pattern marks for the pro chart, and today's screener."""

from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel, Field

from backend.analytics.patterns.library import BY_ID, PATTERNS
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Setup, backtest, baseline, scan, state, trade
from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, instrument
from backend.core.errors import ApiError
from backend.integrations.angel import AngelClient
from backend.services import backtests, candles, pattern_scan, series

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


class BacktestIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)
    patterns: list[str] = Field(default_factory=list, max_length=80)  # empty = all
    hold: Annotated[int, Field(ge=1, le=60)] = 5
    entry: Literal["next_open", "breakout"] = "next_open"
    exit: Literal["hold", "stop_target"] = "hold"
    rr: Annotated[float, Field(ge=0.5, le=5)] = 2.0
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
    ret: float
    mfe: float
    mae: float
    outcome: str


class OccurrenceOut(BaseModel):
    pattern: str
    side: str
    start_t: int
    end_t: int
    trade: TradeOut | None


class StatOut(BaseModel):
    pattern: str
    name: str
    side: str
    seen: int
    trades: int
    untriggered: int
    win_rate: float | None
    avg_ret: float | None
    median_ret: float | None
    best: float | None
    worst: float | None
    profit_factor: float | None
    avg_mfe: float | None
    avg_mae: float | None
    edge: float | None
    targets: int
    stops: int


class TodayOut(BaseModel):
    pattern: str
    name: str
    side: str
    state: str
    end_t: int


class BacktestOut(BaseModel):
    symbol: str
    name: str
    as_of: date | None
    years: int
    baseline: float  # average move over `hold` candles from any open, for comparison
    candles: list[CandleOut]
    occurrences: list[OccurrenceOut]
    stats: list[StatOut]
    today: list[TodayOut]  # patterns completed on the last two candles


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
    setup = Setup(hold=body.hold, entry=body.entry, exit=body.exit, rr=body.rr)
    hits, stats = backtest(b, setup, chosen, start=first)
    base = baseline(b, body.hold, first)
    ts = [x.ts for x in raw]
    occ: list[OccurrenceOut] = []
    for h in hits[-MAX_OCCURRENCES:]:
        t = trade(b, h, setup)
        occ.append(
            OccurrenceOut(
                pattern=h.pattern,
                side=h.side,
                start_t=ts[h.start],
                end_t=ts[h.end],
                trade=None
                if t is None
                else TradeOut(
                    entry_t=ts[t.entry_i],
                    entry=round(t.entry, 2),
                    exit_t=ts[t.exit_i],
                    exit=round(t.exit, 2),
                    ret=round(t.ret_pct, 2),
                    mfe=round(t.mfe_pct, 2),
                    mae=round(t.mae_pct, 2),
                    outcome=t.outcome,
                ),
            )
        )
    out_stats = []
    for p in chosen:
        st = stats[p.id]
        if not st.seen:
            continue
        s = st.summary(base if p.side != "bear" else -base)
        out_stats.append(StatOut(pattern=p.id, name=p.name, side=p.side, **s))  # type: ignore[arg-type]
    out_stats.sort(key=lambda x: (-x.seen, x.name))
    recent = scan(b, chosen, start=len(b) - 2)
    return BacktestOut(
        symbol=inst.symbol,
        name=inst.name,
        as_of=series.ist(raw[-1].ts).date(),
        years=body.years,
        baseline=round(base, 2),
        candles=[
            CandleOut(t=x.ts, o=x.o / 100, h=x.h / 100, l=x.low / 100, c=x.c / 100)
            for x in raw[show:]
        ],
        occurrences=occ,
        stats=out_stats,
        today=[
            TodayOut(
                pattern=h.pattern,
                name=BY_ID[h.pattern].name,
                side=h.side,
                state=state(b, h),
                end_t=ts[h.end],
            )
            for h in recent
        ],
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


@router.get("/marks", response_model=list[MarkOut])
def marks(symbol: str, found: Found, db: Db) -> list[MarkOut]:
    """Patterns on the stored daily candles of the last two years (for the pro chart)."""
    inst = instrument(db, symbol)
    bars = candles.load(db, inst.token, "1d") or []
    if len(bars) < 30:
        return []
    start = max(0, len(bars) - 520)
    window = bars[max(0, start - 60) :]
    b = _bars(window)
    offset = len(window) - (len(bars) - start)
    return [
        MarkOut(t=window[h.end].ts, pattern=h.pattern, name=BY_ID[h.pattern].name, side=h.side)
        for h in scan(b, start=offset)
    ]
