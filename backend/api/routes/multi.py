"""Multi-stock run API: one strategy on a batch of stored stocks (the page sends ~25 at a time)."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.backtest.types import ExitReason
from backend.analytics.strategy import library
from backend.api.deps import Db, Found
from backend.api.routes.scan import ScanRowOut, row_out
from backend.core.errors import ApiError
from backend.reference.brokers import DEFAULT_PROFILE
from backend.services import broker_profiles, daily_cap, instruments, multi
from backend.services.backtests import Period

router = APIRouter(prefix="/api/backtests")
IST = ZoneInfo("Asia/Kolkata")


MAX_SYMBOLS = 50  # per request; the page sends 25 at a time
# stocks a user may run per day: ~33 KB of candles each, so 1,000 = ~33 MB (two Nifty 500 runs)
DAILY_STOCKS = 1000


class MultiIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strategy_id: Annotated[str, Field(max_length=60)]
    symbols: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=40)]],
        Field(min_length=1, max_length=MAX_SYMBOLS),
    ]
    timeframe: Literal["1D", "1W"] = "1D"
    period: Period = "5Y"
    start: datetime | None = None
    end: datetime | None = None
    capital_per_stock: Annotated[Decimal, Field(gt=0, le=Decimal(10) ** 10)] = Decimal(10_000)
    broker: Annotated[str, Field(max_length=40)] = DEFAULT_PROFILE
    slippage_pct: Annotated[Decimal, Field(ge=0, le=2)] = Decimal("0.05")
    slab_pct: Annotated[Decimal, Field(ge=0, le=50)] = Decimal(30)
    use_strategy_risk: bool = False  # the strategy's own stop / target / trailing


class TradeLite(BaseModel):
    entry_t: int
    exit_t: int
    entry_price: str
    exit_price: str
    net_pnl: str
    pnl_pct: str
    exit_reason: ExitReason
    is_open: bool


class SplitOut(BaseModel):
    t: int
    ratio: str


class StockOut(BaseModel):
    symbol: str
    name: str
    industry: str
    row: ScanRowOut
    buy_hold_pct: str | None
    start_t: int
    end_t: int
    price_min: str
    price_max: str
    splits: list[SplitOut]
    equity: list[tuple[int, float]]
    trades: list[TradeLite]


class SkippedOut(BaseModel):
    symbol: str
    reason: str


class MultiOut(BaseModel):
    stocks: list[StockOut]
    skipped: list[SkippedOut]
    nifty: list[tuple[int, float]]


@router.post("/multi", response_model=MultiOut)
def run_multi(body: MultiIn, found: Found, db: Db) -> MultiOut:
    user, _ = found
    symbols = list(dict.fromkeys(s.upper() for s in body.symbols))
    if len(symbols) > multi.MAX_BATCH:
        raise ApiError(422, "invalid_input", f"Send at most {multi.MAX_BATCH} stocks per batch.")
    strategy = library.by_id(body.strategy_id)
    if strategy is None:
        raise ApiError(404, "not_found", "Strategy not found.")
    if body.timeframe not in strategy.timeframes:
        raise ApiError(422, "invalid_input", f"{strategy.name} does not run on {body.timeframe}.")
    own = body.use_strategy_risk
    try:
        settings = Settings(
            capital=body.capital_per_stock,
            sizing=Sizing(compounding=False),
            broker=broker_profiles.resolve(db, user.id, body.broker),
            slippage_pct=body.slippage_pct,
            stop_loss=strategy.stop_loss if own else None,
            target=strategy.target if own else None,
            trailing=strategy.trailing if own else None,
            breakeven=strategy.breakeven if own else None,
        )
    except broker_profiles.NoProfileError as exc:
        raise ApiError(422, "invalid_input", str(exc)) from exc
    except ValidationError as exc:
        raise ApiError(422, "invalid_input", "Unknown broker profile.") from exc
    today = datetime.now(IST).date()
    if not daily_cap.take(db, "multi", user.id, today, len(symbols), DAILY_STOCKS):
        left = DAILY_STOCKS - daily_cap.used(db, "multi", user.id, today)
        raise ApiError(
            403,
            "daily_limit",
            f"Daily limit reached: {DAILY_STOCKS} stocks a day ({left} left). Try again tomorrow.",
        )
    lo = body.start.date() if body.start else None
    hi = body.end.date() if body.end else None
    stocks: list[StockOut] = []
    skipped: list[SkippedOut] = []
    for sym in symbols:
        inst = instruments.by_symbol(db, sym)
        if inst is None or inst.kind != "EQ":
            skipped.append(SkippedOut(symbol=sym, reason="not an NSE stock"))
            continue
        res = multi.run_stock(
            db, inst, strategy, settings, body.timeframe, body.period, lo, hi, body.slab_pct, today
        )
        if isinstance(res, multi.Skipped):
            skipped.append(SkippedOut(symbol=res.symbol, reason=res.reason))
            continue
        stocks.append(
            StockOut(
                symbol=inst.symbol,
                name=inst.name,
                industry=inst.industry,
                row=row_out(res.row),
                buy_hold_pct=None if res.buy_hold_pct is None else str(res.buy_hold_pct),
                start_t=res.start_ts,
                end_t=res.end_ts,
                price_min=str(res.price_min),
                price_max=str(res.price_max),
                splits=[SplitOut(t=f.ts, ratio=str(f.ratio)) for f in res.splits],
                equity=res.equity,
                trades=[
                    TradeLite(
                        entry_t=t.entry_ts,
                        exit_t=t.exit_ts,
                        entry_price=str(t.entry_price),
                        exit_price=str(t.exit_price),
                        net_pnl=str(t.net_pnl),
                        pnl_pct=str(t.pnl_pct.quantize(Decimal("0.01"))),
                        exit_reason=t.exit_reason,
                        is_open=t.is_open,
                    )
                    for t in res.trades
                ],
            )
        )
    return MultiOut(
        stocks=stocks,
        skipped=skipped,
        nifty=multi.nifty_weekly(db, body.period, lo, hi, today),
    )
