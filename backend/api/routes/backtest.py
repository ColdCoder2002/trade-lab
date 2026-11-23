"""Backtest API."""

from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.analytics import backtest
from backend.api.deps import instrument, require_user
from backend.core.errors import ApiError
from backend.db.models import User
from backend.db.session import get_db
from backend.services import candles

router = APIRouter(prefix="/api/backtest")


class TradeOut(BaseModel):
    entry_day: date
    entry_price: str
    exit_day: date
    exit_price: str
    qty: int
    pnl: str
    pnl_pct: str
    is_open: bool


class LinePoint(BaseModel):
    time: date
    value: str


class BacktestOut(BaseModel):
    symbol: str
    fast: int
    slow: int
    start_day: date
    end_day: date
    capital: str
    final_equity: str
    total_return_pct: str
    cagr_pct: str
    max_drawdown_pct: str
    win_rate_pct: str
    buy_hold_return_pct: str
    closed_trades: int
    trades: list[TradeOut]
    fast_line: list[LinePoint]
    slow_line: list[LinePoint]


def _line(days: list[date], values: list[Decimal | None]) -> list[LinePoint]:
    return [
        LinePoint(time=d, value=str(v.quantize(backtest.TWO_DP)))
        for d, v in zip(days, values, strict=True)
        if v is not None
    ]


@router.get("/ema-crossover", response_model=BacktestOut)
def ema_crossover(
    symbol: str,
    _: Annotated[User, Depends(require_user)],
    db: Annotated[Session, Depends(get_db)],
    fast: Annotated[int, Query(ge=2, le=200)] = 20,
    slow: Annotated[int, Query(ge=3, le=400)] = 50,
) -> BacktestOut:
    if fast >= slow:
        raise ApiError(422, "invalid_input", "Fast EMA must be shorter than slow EMA.")
    inst = instrument(db, symbol)
    rows = candles.daily_bars(db, inst.token)
    if len(rows) <= slow:
        raise ApiError(409, "not_enough_data", "Not enough data yet. Update data first.")
    bars = [backtest.Bar(day=r.day, open=r.open, close=r.close) for r in rows]
    res = backtest.run(bars, fast=fast, slow=slow)
    days = [b.day for b in bars]
    return BacktestOut(
        symbol=inst.symbol,
        fast=fast,
        slow=slow,
        start_day=days[0],
        end_day=days[-1],
        capital=str(res.capital),
        final_equity=str(res.final_equity),
        total_return_pct=str(res.total_return_pct),
        cagr_pct=str(res.cagr_pct),
        max_drawdown_pct=str(res.max_drawdown_pct),
        win_rate_pct=str(res.win_rate_pct),
        buy_hold_return_pct=str(res.buy_hold_return_pct),
        closed_trades=sum(1 for t in res.trades if not t.is_open),
        trades=[
            TradeOut(
                entry_day=t.entry_day,
                entry_price=str(t.entry_price),
                exit_day=t.exit_day,
                exit_price=str(t.exit_price),
                qty=t.qty,
                pnl=str(t.pnl),
                pnl_pct=str(t.pnl_pct),
                is_open=t.is_open,
            )
            for t in res.trades
        ],
        fast_line=_line(days, res.fast),
        slow_line=_line(days, res.slow),
    )
