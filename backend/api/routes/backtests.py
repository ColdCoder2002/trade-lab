"""Backtest API: run a strategy on one stock and get the full report."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from backend.analytics.backtest import explain, metrics
from backend.analytics.backtest.charges import Charges
from backend.analytics.backtest.metrics import Summary
from backend.analytics.backtest.settings import (
    DEFAULT_BREAKEVEN,
    DEFAULT_STOP,
    DEFAULT_TARGET,
    DEFAULT_TRAIL,
    Accuracy,
    Settings,
    Sizing,
)
from backend.analytics.backtest.types import ExitReason, Trade
from backend.analytics.strategy import library
from backend.analytics.strategy.risk import AtrTrail, Breakeven, Stop, Trailing
from backend.analytics.strategy.schema import Strategy, Timeframe
from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, instrument
from backend.core.errors import ApiError
from backend.integrations.angel import AngelClient
from backend.reference.brokers import DEFAULT_PROFILE, PROFILES, BrokerProfile
from backend.services import backtests, broker_profiles, runs
from backend.services.backtests import Period

router = APIRouter(prefix="/api/backtests")
IST = ZoneInfo("Asia/Kolkata")
MAX_POINTS = 1500
RISK_FIELDS = ("stop_loss", "target", "trailing", "breakeven")


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BacktestIn(_In):
    strategy_id: Annotated[str | None, Field(max_length=60)] = None
    strategy: Strategy | None = None  # a custom strategy instead of a built-in one
    symbol: Annotated[str, Field(min_length=1, max_length=40)]
    timeframe: Timeframe = "1D"
    period: Period = "5Y"
    start: datetime | None = None
    end: datetime | None = None
    capital: Annotated[Decimal, Field(gt=0, le=Decimal(10) ** 10)] = Decimal(100_000)
    sizing: Sizing = Sizing()
    broker: str | BrokerProfile = DEFAULT_PROFILE
    slippage_pct: Annotated[Decimal, Field(ge=0, le=2)] = Decimal("0.05")
    accuracy: Accuracy = "realistic"
    same_bar: Literal["path", "conservative"] = "path"
    cooldown_bars: Annotated[int, Field(ge=0, le=500)] = 0
    max_hold_bars: Annotated[int | None, Field(ge=1, le=10000)] = None
    # left out = the strategy's default; null = off
    stop_loss: Stop | None = None
    target: Stop | None = None
    trailing: Trailing | None = None
    breakeven: Breakeven | None = None
    train_test: bool = False
    slab_pct: Annotated[Decimal, Field(ge=0, le=50)] = Decimal(30)  # income tax slab for intraday

    @model_validator(mode="after")
    def _one_strategy(self) -> "BacktestIn":
        if (self.strategy_id is None) == (self.strategy is None):
            raise ValueError("send either strategy_id or strategy")
        return self


# ---------- output ----------


class ChargesOut(BaseModel):
    brokerage: str
    stt: str
    exchange: str
    sebi: str
    stamp: str
    gst: str
    dp: str
    total: str


class StatsOut(BaseModel):
    trades: int
    wins: int
    losses: int
    win_rate_pct: str
    profit_factor: str | None
    avg_win: str
    avg_loss: str
    expectancy: str
    best: str
    worst: str
    longest_losing_streak: int
    avg_bars_held: str


class SummaryOut(BaseModel):
    capital: str
    final_equity: str
    net_pnl: str
    gross_pnl: str
    charges: ChargesOut
    return_pct: str
    gross_return_pct: str
    cagr_pct: str
    max_drawdown: str
    max_drawdown_pct: str
    sharpe: float
    sortino: float
    calmar: str | None
    exposure_pct: str
    stats: StatsOut
    ambiguous: int
    resolved_by_intrabar: int
    ambiguous_best: str
    ambiguous_worst: str


class TradeOut(BaseModel):
    side: str
    days_held: int  # calendar days from buy to sell
    entry_t: int
    entry_price: str
    exit_t: int
    exit_price: str
    qty: int
    exit_reason: ExitReason
    gross_pnl: str
    charges: str
    net_pnl: str
    pnl_pct: str
    bars_held: int
    is_open: bool
    ambiguous: bool
    charges_detail: ChargesOut
    initial_stop: str | None  # stop-loss level when the trade opened
    target: str | None
    entry_reasons: list[str]
    exit_reasons: list[str]


class PointOut(BaseModel):
    t: int
    equity: str
    drawdown_pct: str


class NoteOut(BaseModel):
    code: str
    message: str


class TaxYearOut(BaseModel):
    fy: str
    stcg: str
    ltcg: str
    speculative: str
    losses_used: str
    exemption_used: str
    taxable_stcg: str
    taxable_ltcg: str
    taxable_speculative: str
    tax_stcg: str
    tax_ltcg: str
    tax_speculative: str
    cess: str
    total: str
    carry_forward: str
    rates: list[str]


class TaxOut(BaseModel):
    years: list[TaxYearOut]
    total: str
    slab_pct: str
    after_tax_pnl: str
    after_tax_return_pct: str


class BacktestOut(BaseModel):
    strategy: Strategy
    symbol: str
    name: str
    timeframe: Timeframe
    product: str
    period: Period
    start_t: int
    end_t: int
    bars: int
    settings: dict[str, object]
    summary: SummaryOut
    buy_hold_pct: str | None
    nifty_pct: str | None
    trades: list[TradeOut]
    equity: list[PointOut]
    notes: list[NoteOut]
    train: SummaryOut | None
    test: SummaryOut | None
    split_t: int | None
    tax: TaxOut
    # filled per request, not stored with the result
    run_id: int | None = None
    saved: bool = False
    cached: bool = False


def _s(v: Decimal) -> str:
    return str(v)


def _charges(c: Charges) -> ChargesOut:
    return ChargesOut(
        brokerage=_s(c.brokerage),
        stt=_s(c.stt),
        exchange=_s(c.exchange),
        sebi=_s(c.sebi),
        stamp=_s(c.stamp),
        gst=_s(c.gst),
        dp=_s(c.dp),
        total=_s(c.total),
    )


def _summary(s: Summary) -> SummaryOut:
    st = s.stats
    return SummaryOut(
        capital=_s(s.capital),
        final_equity=_s(s.final_equity),
        net_pnl=_s(s.net_pnl),
        gross_pnl=_s(s.gross_pnl),
        charges=_charges(s.charges),
        return_pct=_s(s.return_pct),
        gross_return_pct=_s(s.gross_return_pct),
        cagr_pct=_s(s.cagr_pct),
        max_drawdown=_s(s.max_drawdown),
        max_drawdown_pct=_s(s.max_drawdown_pct),
        sharpe=s.sharpe,
        sortino=s.sortino,
        calmar=None if s.calmar is None else _s(s.calmar),
        exposure_pct=_s(s.exposure_pct),
        stats=StatsOut(
            trades=st.trades,
            wins=st.wins,
            losses=st.losses,
            win_rate_pct=_s(st.win_rate_pct),
            profit_factor=None if st.profit_factor is None else _s(st.profit_factor),
            avg_win=_s(st.avg_win),
            avg_loss=_s(st.avg_loss),
            expectancy=_s(st.expectancy),
            best=_s(st.best),
            worst=_s(st.worst),
            longest_losing_streak=st.longest_losing_streak,
            avg_bars_held=_s(st.avg_bars_held),
        ),
        ambiguous=s.ambiguous,
        resolved_by_intrabar=s.resolved_by_intrabar,
        ambiguous_best=_s(s.ambiguous_best),
        ambiguous_worst=_s(s.ambiguous_worst),
    )


def _trade(t: Trade, why: explain.Reasons) -> TradeOut:
    return TradeOut(
        side=t.side,
        days_held=(t.exit_ts - t.entry_ts) // 86400,
        entry_t=t.entry_ts,
        entry_price=_s(t.entry_price),
        exit_t=t.exit_ts,
        exit_price=_s(t.exit_price),
        qty=t.qty,
        exit_reason=t.exit_reason,
        gross_pnl=_s(t.gross_pnl),
        charges=_s(t.charges.total),
        net_pnl=_s(t.net_pnl),
        pnl_pct=_s(t.pnl_pct.quantize(Decimal("0.01"))),
        bars_held=t.bars_held,
        is_open=t.is_open,
        ambiguous=t.ambiguous,
        charges_detail=_charges(t.charges),
        initial_stop=None if t.initial_stop is None else _s(t.initial_stop),
        target=None if t.target is None else _s(t.target),
        entry_reasons=why.entry,
        exit_reasons=why.exit,
    )


def _points(o: backtests.Outcome) -> list[PointOut]:
    eq = o.full.result.equity
    step = max(1, -(-len(eq) // MAX_POINTS))
    keep = list(range(0, len(eq), step))
    if keep and keep[-1] != len(eq) - 1:
        keep.append(len(eq) - 1)
    return [
        PointOut(t=eq[i].ts, equity=_s(eq[i].equity), drawdown_pct=_s(o.drawdown[i])) for i in keep
    ]


def _tax(o: backtests.Outcome) -> TaxOut:
    s = o.full.summary
    after = s.net_pnl - o.tax.total
    years = [
        TaxYearOut.model_validate(
            {k: _s(v) if isinstance(v, Decimal) else v for k, v in vars(y).items()}
        )
        for y in o.tax.years
    ]
    return TaxOut(
        years=years,
        total=_s(o.tax.total),
        slab_pct=_s(o.tax.slab_pct),
        after_tax_pnl=_s(after),
        after_tax_return_pct=_s(metrics.pct(after, s.capital)),
    )


def _notes(o: backtests.Outcome) -> list[NoteOut]:
    out = [
        NoteOut(
            code="possible_split",
            message=f"Price jumped by about {f.ratio}x overnight on "
            f"{datetime.fromtimestamp(f.ts, IST):%d %b %Y}: possibly an unadjusted split or bonus.",
        )
        for f in o.splits
    ]
    s = o.full.summary
    if s.ambiguous:
        out.append(
            NoteOut(
                code="ambiguous",
                message=f"{s.ambiguous} trade(s) hit stop and target in the same candle; "
                f"net P&L could range from ₹{s.ambiguous_worst} to ₹{s.ambiguous_best}.",
            )
        )
    if o.product == "MIS":
        out.append(NoteOut(code="intraday", message="Intraday (MIS): positions close by 15:15."))
    return out


def _settings(body: BacktestIn, strategy: Strategy, broker: str | BrokerProfile) -> Settings:
    risk = {
        k: getattr(body, k) if k in body.model_fields_set else getattr(strategy, k)
        for k in RISK_FIELDS
    }
    try:
        return Settings(
            capital=body.capital,
            sizing=body.sizing,
            broker=broker,
            slippage_pct=body.slippage_pct,
            accuracy=body.accuracy,
            same_bar=body.same_bar,
            cooldown_bars=body.cooldown_bars,
            max_hold_bars=body.max_hold_bars,
            **risk,
        )
    except ValidationError as exc:
        msg = exc.errors()[0]["msg"].removeprefix("Value error, ")
        raise ApiError(422, "invalid_input", msg[:1].upper() + msg[1:] + ".") from exc


@router.post("", response_model=BacktestOut)
def run_backtest(body: BacktestIn, found: Found, db: Db, angel: Angel) -> BacktestOut:
    user, session = found
    strategy = body.strategy or library.by_id(body.strategy_id or "")
    if strategy is None:
        raise ApiError(404, "not_found", "Strategy not found.")
    if body.timeframe not in strategy.timeframes:
        allowed = ", ".join(strategy.timeframes)
        raise ApiError(422, "invalid_input", f"This strategy runs on {allowed} only.")
    try:
        broker = broker_profiles.resolve(db, user.id, body.broker)
    except broker_profiles.NoProfileError as exc:
        raise ApiError(422, "invalid_input", str(exc)) from exc
    settings = _settings(body, strategy, broker)
    inst = instrument(db, body.symbol)
    today = datetime.now(IST).date()
    request = body.model_dump(mode="json") | {"_set": sorted(body.model_fields_set)}
    request["broker"] = broker if isinstance(broker, str) else broker.model_dump(mode="json")
    strategy_json = strategy.model_dump(mode="json")
    data = runs.data_version(db, inst.token)
    key = runs.cache_key(request, strategy_json, data, today)
    hit = runs.find(db, user.id, key)
    if hit is not None:
        db.commit()  # keeps the cached run fresh
        out = BacktestOut.model_validate_json(runs.unpack(hit.result))
        return out.model_copy(update={"run_id": hit.id, "saved": hit.saved, "cached": True})
    job = backtests.Job(
        strategy=strategy,
        timeframe=body.timeframe,
        settings=settings,
        period=body.period,
        start=body.start.date() if body.start else None,
        end=body.end.date() if body.end else None,
        train_test=body.train_test,
        slab_pct=body.slab_pct,
    )
    clients: list[AngelClient] = []

    def client() -> AngelClient:
        if not clients:
            clients.append(angel_client(angel, session))
        return clients[0]

    try:
        with angel_errors(user, "backtest"):
            o = backtests.run_job(db, inst.token, job, client, today)
    except backtests.NotEnoughDataError as exc:
        raise ApiError(409, "not_enough_data", str(exc)) from exc
    out = BacktestOut(
        strategy=strategy,
        symbol=inst.symbol,
        name=inst.name,
        timeframe=body.timeframe,
        product=o.product,
        period=body.period,
        start_t=o.candles[0].ts,
        end_t=o.candles[-1].ts,
        bars=len(o.candles),
        settings=settings.model_dump(mode="json"),
        summary=_summary(o.full.summary),
        buy_hold_pct=None if o.buy_hold is None else _s(o.buy_hold.return_pct),
        nifty_pct=None if o.nifty_pct is None else _s(o.nifty_pct),
        trades=[_trade(t, w) for t, w in zip(o.full.result.trades, o.reasons, strict=True)],
        equity=_points(o),
        notes=_notes(o),
        train=None if o.train is None else _summary(o.train.summary),
        test=None if o.test is None else _summary(o.test.summary),
        split_t=o.split_ts,
        tax=_tax(o),
    )
    # the data may have been downloaded just now: key on what is stored after the run
    key = runs.cache_key(request, strategy_json, runs.data_version(db, inst.token), today)
    row = runs.store(
        db,
        user.id,
        key,
        symbol=inst.symbol,
        strategy_id=strategy.id,
        strategy_name=strategy.name,
        timeframe=body.timeframe,
        period=body.period,
        request=request,
        summary=run_summary(out),
        result_json=out.model_dump_json(exclude={"run_id", "saved", "cached"}),
    )
    db.commit()
    return out.model_copy(update={"run_id": row.id, "saved": row.saved})


def run_summary(out: BacktestOut) -> dict[str, object]:
    """The few numbers a list of runs shows."""
    s = out.summary
    return {
        "return_pct": s.return_pct,
        "cagr_pct": s.cagr_pct,
        "max_drawdown_pct": s.max_drawdown_pct,
        "trades": s.stats.trades,
        "win_rate_pct": s.stats.win_rate_pct,
        "net_pnl": s.net_pnl,
        "after_tax_return_pct": out.tax.after_tax_return_pct,
        "buy_hold_pct": out.buy_hold_pct,
        "start_t": out.start_t,
        "end_t": out.end_t,
        "capital": s.capital,
    }


# ---------- form options ----------


class BrokerOut(BaseModel):
    id: str
    name: str


class OptionsOut(BaseModel):
    brokers: list[BrokerOut]
    default_broker: str
    periods: list[str]
    timeframes: list[str]
    capital: str
    slippage_pct: str
    stop_loss: Stop
    target: Stop
    trailing: AtrTrail
    breakeven: Breakeven
    my_broker: BrokerProfile | None  # the user's own plan, used as broker "my"


@router.get("/options", response_model=OptionsOut)
def options(found: Found, db: Db) -> OptionsOut:
    """Form defaults: used when a strategy has no default of its own (trailing starts off)."""
    return OptionsOut(
        brokers=[BrokerOut(id=p.id, name=p.name) for p in PROFILES.values()],
        default_broker=DEFAULT_PROFILE,
        periods=["1Y", "3Y", "5Y", "10Y", "15Y", "max", "custom"],
        timeframes=["1D", "1W", "1h", "15m"],
        capital="100000",
        slippage_pct="0.05",
        stop_loss=DEFAULT_STOP,
        target=DEFAULT_TARGET,
        trailing=DEFAULT_TRAIL,
        breakeven=DEFAULT_BREAKEVEN,
        my_broker=broker_profiles.get(db, found[0].id),
    )
