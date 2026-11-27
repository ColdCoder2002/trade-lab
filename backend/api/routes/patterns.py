"""Candlestick patterns: the catalog, each pattern's track record on a stock (for the Patterns
page and its chart), pattern marks for the pro chart, and today's screener."""

from dataclasses import asdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel, Field

from backend.analytics.backtest.charges import Charges
from backend.analytics.patterns.library import BY_ID, PATTERNS
from backend.analytics.patterns.money import Money, Priced, Totals, price, totals
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import (
    Setup,
    StopKind,
    TargetKind,
    backtest,
    baseline,
    scan,
    state,
)
from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, instrument
from backend.api.routes.backtests import ChargesOut
from backend.core.errors import ApiError
from backend.integrations.angel import AngelClient
from backend.reference.brokers import DEFAULT_PROFILE, PROFILES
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
    hold: Annotated[int, Field(ge=1, le=60)] = 10
    entry: Literal["next_open", "breakout"] = "next_open"
    sl: StopKind = "pattern_atr"
    sl_value: Annotated[float, Field(gt=0, le=20)] = 1.5
    target: TargetKind = "rr"
    target_value: Annotated[float, Field(gt=0, le=50)] = 2.0
    breakeven: bool = False
    years: Annotated[int, Field(ge=1, le=15)] = 5
    capital: Annotated[Decimal, Field(ge=1000, le=10**9)] = Decimal(100_000)
    risk_pct: Annotated[Decimal, Field(gt=0, le=100)] = Decimal(1)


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
    ret: float  # % in the pattern's direction, before charges
    mfe: float
    mae: float
    outcome: str  # target / stop / breakeven / time
    stop: float | None
    target: float | None
    atr: float | None
    r: float | None  # result in multiples of the risk
    bars: int  # candles held
    days: int  # calendar days held
    ambiguous: bool
    qty: int
    gross: str
    charges: ChargesOut
    net: str
    net_pct: str


class OccurrenceOut(BaseModel):
    pattern: str
    side: str
    start_t: int
    end_t: int
    trade: TradeOut | None
    skipped: str | None  # why there is no trade: untriggered / too_wide / no_room / ...


class MoneyOut(BaseModel):
    trades: int
    wins: int
    losses: int
    win_rate: str | None
    gross_profit: str
    gross_loss: str
    net: str
    charges: str
    avg_win: str | None
    avg_loss: str | None
    expectancy: str | None
    profit_factor: str | None
    max_drawdown: str
    longest_losing_streak: int
    avg_bars: str | None
    avg_days: str | None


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
    too_wide: int
    avg_r: float | None
    avg_bars: float | None
    targets: int
    stops: int
    breakevens: int
    time_exits: int
    money: MoneyOut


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
    capital: str
    risk_pct: str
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
    setup = Setup(
        hold=body.hold,
        entry=body.entry,
        sl=body.sl,
        sl_value=body.sl_value,
        target=body.target,
        target_value=body.target_value,
        breakeven=body.breakeven,
    )
    res = backtest(b, setup, chosen, start=first)
    base = baseline(b, body.hold, first)
    ts = [x.ts for x in raw]
    m = Money(capital=body.capital, risk_pct=body.risk_pct)
    profile = PROFILES[DEFAULT_PROFILE]
    priced = {k: price(t, ts, m, profile) for k, t in res.trades.items()}
    occ: list[OccurrenceOut] = []
    for h in res.hits[-MAX_OCCURRENCES:]:
        p = priced.get((h.pattern, h.end))
        occ.append(
            OccurrenceOut(
                pattern=h.pattern,
                side=h.side,
                start_t=ts[h.start],
                end_t=ts[h.end],
                trade=None if p is None else _trade_out(p),
                skipped=res.skips.get((h.pattern, h.end)),
            )
        )
    out_stats = []
    for pat in chosen:
        st = res.stats[pat.id]
        if not st.seen:
            continue
        s = st.summary(base if pat.side != "bear" else -base)
        rows = [priced[(t.hit.pattern, t.hit.end)] for t in st.trades]
        out_stats.append(
            StatOut(pattern=pat.id, name=pat.name, side=pat.side, money=_money(totals(rows)), **s)  # type: ignore[arg-type]
        )
    out_stats.sort(key=lambda x: (-x.seen, x.name))
    recent = scan(b, chosen, start=len(b) - 2)
    return BacktestOut(
        symbol=inst.symbol,
        name=inst.name,
        as_of=series.ist(raw[-1].ts).date(),
        years=body.years,
        capital=str(body.capital),
        risk_pct=str(body.risk_pct),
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


def _opt(v: Decimal | None) -> str | None:
    return None if v is None else str(v)


def _charges_out(c: Charges) -> ChargesOut:
    return ChargesOut(**{k: str(v) for k, v in asdict(c).items()}, total=str(c.total))


def _trade_out(p: Priced) -> TradeOut:
    t = p.trade
    r = t.r_multiple
    return TradeOut(
        entry_t=p.entry_ts,
        entry=round(t.entry, 2),
        exit_t=p.exit_ts,
        exit=round(t.exit, 2),
        ret=round(t.ret_pct, 2),
        mfe=round(t.mfe_pct, 2),
        mae=round(t.mae_pct, 2),
        outcome=t.outcome,
        stop=None if t.stop is None else round(t.stop, 2),
        target=None if t.target is None else round(t.target, 2),
        atr=None if t.atr is None else round(t.atr, 2),
        r=None if r is None else round(r, 2),
        bars=t.bars_held,
        days=(p.exit_ts - p.entry_ts) // 86400,
        ambiguous=t.ambiguous,
        qty=p.qty,
        gross=str(p.gross),
        charges=_charges_out(p.charges),
        net=str(p.net),
        net_pct=str(p.pct),
    )


def _money(x: Totals) -> MoneyOut:
    return MoneyOut(
        trades=x.trades,
        wins=x.wins,
        losses=x.losses,
        win_rate=_opt(x.win_rate),
        gross_profit=str(x.gross_profit),
        gross_loss=str(x.gross_loss),
        net=str(x.net),
        charges=str(x.charges),
        avg_win=_opt(x.avg_win),
        avg_loss=_opt(x.avg_loss),
        expectancy=_opt(x.expectancy),
        profit_factor=_opt(x.profit_factor),
        max_drawdown=str(x.max_drawdown),
        longest_losing_streak=x.longest_losing_streak,
        avg_bars=_opt(x.avg_bars),
        avg_days=_opt(x.avg_days),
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
