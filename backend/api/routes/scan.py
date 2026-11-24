"""Strategy scan API: a batch of built-in strategies on one stock."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.backtest.types import ExitReason
from backend.analytics.strategy import library
from backend.analytics.strategy.risk import Breakeven, Stop, Trailing
from backend.analytics.strategy.schema import Timeframe
from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, instrument
from backend.core.errors import ApiError
from backend.integrations.angel import AngelClient
from backend.reference.brokers import DEFAULT_PROFILE
from backend.services import backtests, broker_profiles, scan
from backend.services.backtests import Period

router = APIRouter(prefix="/api/backtests")
IST = ZoneInfo("Asia/Kolkata")
MAX_BATCH = 12


class ScanIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: Annotated[str, Field(min_length=1, max_length=40)]
    timeframe: Timeframe = "1D"
    strategy_ids: Annotated[list[Annotated[str, Field(max_length=60)]], Field(min_length=1)]
    period: Period = "5Y"
    start: datetime | None = None
    end: datetime | None = None
    capital: Annotated[Decimal, Field(gt=0, le=Decimal(10) ** 10)] = Decimal(100_000)
    broker: Annotated[str, Field(max_length=40)] = DEFAULT_PROFILE
    slippage_pct: Annotated[Decimal, Field(ge=0, le=2)] = Decimal("0.05")
    slab_pct: Annotated[Decimal, Field(ge=0, le=50)] = Decimal(30)


class HoldOut(BaseModel):
    avg_days: str
    min_days: int
    max_days: int
    avg_bars: str
    min_bars: int
    max_bars: int


class ScanRowOut(BaseModel):
    strategy_id: str
    return_pct: str
    cagr_pct: str
    net_pnl: str
    final_equity: str
    max_drawdown_pct: str
    sharpe: float
    exposure_pct: str
    trades: int
    wins: int
    losses: int
    open_trades: int
    win_rate_pct: str
    profit_factor: str | None
    expectancy: str
    avg_win: str
    avg_loss: str
    best: str
    worst: str
    best_pct: str
    worst_pct: str
    charges: str
    tax: str
    after_tax_return_pct: str
    hold: HoldOut
    exit_reasons: dict[ExitReason, int]
    train_return_pct: str | None
    test_return_pct: str | None
    stop_loss: Stop | None
    target: Stop | None
    trailing: Trailing | None
    breakeven: Breakeven | None


class BuyHoldOut(BaseModel):
    return_pct: str
    cagr_pct: str
    max_drawdown_pct: str
    final_equity: str


class ScanOut(BaseModel):
    symbol: str
    name: str
    timeframe: Timeframe
    product: str
    start_t: int
    end_t: int
    bars: int
    buy_hold: BuyHoldOut | None
    nifty_pct: str | None
    rows: list[ScanRowOut]


def _s(v: Decimal | None) -> str | None:
    return None if v is None else str(v)


def row_out(r: scan.Row) -> ScanRowOut:
    s, st, h = r.summary, r.summary.stats, r.hold
    return ScanRowOut(
        strategy_id=r.strategy.id,
        return_pct=str(s.return_pct),
        cagr_pct=str(s.cagr_pct),
        net_pnl=str(s.net_pnl),
        final_equity=str(s.final_equity),
        max_drawdown_pct=str(s.max_drawdown_pct),
        sharpe=s.sharpe,
        exposure_pct=str(s.exposure_pct),
        trades=st.trades,
        wins=st.wins,
        losses=st.losses,
        open_trades=r.open_trades,
        win_rate_pct=str(st.win_rate_pct),
        profit_factor=_s(st.profit_factor),
        expectancy=str(st.expectancy),
        avg_win=str(st.avg_win),
        avg_loss=str(st.avg_loss),
        best=str(st.best),
        worst=str(st.worst),
        best_pct=str(r.best_pct),
        worst_pct=str(r.worst_pct),
        charges=str(s.charges.total),
        tax=str(r.tax),
        after_tax_return_pct=str(r.after_tax_return_pct),
        hold=HoldOut(
            avg_days=str(h.avg_days),
            min_days=h.min_days,
            max_days=h.max_days,
            avg_bars=str(h.avg_bars),
            min_bars=h.min_bars,
            max_bars=h.max_bars,
        ),
        exit_reasons=r.exits,
        train_return_pct=_s(r.train_return_pct),
        test_return_pct=_s(r.test_return_pct),
        stop_loss=r.settings.stop_loss,
        target=r.settings.target,
        trailing=r.settings.trailing,
        breakeven=r.settings.breakeven,
    )


@router.post("/scan", response_model=ScanOut)
def run_scan(body: ScanIn, found: Found, db: Db, angel: Angel) -> ScanOut:
    user, session = found
    ids = list(dict.fromkeys(body.strategy_ids))
    if len(ids) > MAX_BATCH:
        raise ApiError(422, "invalid_input", f"Send at most {MAX_BATCH} strategies per batch.")
    strategies = []
    for sid in ids:
        s = library.by_id(sid)
        if s is None:
            raise ApiError(404, "not_found", f"Strategy '{sid}' not found.")
        if body.timeframe not in s.timeframes:
            raise ApiError(422, "invalid_input", f"{s.name} does not run on {body.timeframe}.")
        strategies.append(s)
    try:
        base = Settings(
            capital=body.capital,
            sizing=Sizing(compounding=False),
            broker=broker_profiles.resolve(db, user.id, body.broker),
            slippage_pct=body.slippage_pct,
        )
    except broker_profiles.NoProfileError as exc:
        raise ApiError(422, "invalid_input", str(exc)) from exc
    except ValidationError as exc:
        raise ApiError(422, "invalid_input", "Unknown broker profile.") from exc
    inst = instrument(db, body.symbol)
    today = datetime.now(IST).date()
    clients: list[AngelClient] = []

    def client() -> AngelClient:
        if not clients:
            clients.append(angel_client(angel, session))
        return clients[0]

    try:
        with angel_errors(user, "scan"):
            p = backtests.prepare(
                db,
                inst.token,
                body.timeframe,
                body.period,
                body.start.date() if body.start else None,
                body.end.date() if body.end else None,
                client,
                today,
            )
    except backtests.NotEnoughDataError as exc:
        raise ApiError(409, "not_enough_data", str(exc)) from exc
    rows = scan.run(p, strategies, base, body.slab_pct)
    bh = scan.buy_hold_row(p, base)
    nifty = backtests.nifty_pct(db, p)
    return ScanOut(
        symbol=inst.symbol,
        name=inst.name,
        timeframe=body.timeframe,
        product=p.product,
        start_t=p.candles[p.start].ts,
        end_t=p.candles[p.end - 1].ts,
        bars=p.end - p.start,
        buy_hold=None
        if bh is None
        else BuyHoldOut(
            return_pct=str(bh.return_pct),
            cagr_pct=str(bh.cagr_pct),
            max_drawdown_pct=str(bh.max_drawdown_pct),
            final_equity=str(bh.final_equity),
        ),
        nifty_pct=_s(nifty),
        rows=[row_out(r) for r in rows],
    )
