"""Strategies API: built-in strategies and a signal preview on stored candles."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel

from backend.analytics.strategy import library, signals
from backend.analytics.strategy.registry import REGISTRY, Data
from backend.analytics.strategy.schema import Strategy, Timeframe
from backend.api.deps import Db, Found, instrument
from backend.core.errors import ApiError
from backend.services import backtests, candles, series

router = APIRouter(prefix="/api/strategies")

MAX_SIGNALS = 200


def load_data(db: Db, token: str, timeframe: Timeframe) -> Data:
    bars = candles.load(db, token, backtests.BASE[timeframe]) or []
    if timeframe == "1W":
        bars = series.weekly(bars)
    return backtests.to_data(backtests.to_candles(bars))


class ParamOut(BaseModel):
    name: str
    default: float
    lo: float
    hi: float
    integer: bool


class IndicatorOut(BaseModel):
    name: str
    label: str
    params: list[ParamOut]
    outputs: list[str]
    uses_source: bool
    intraday_only: bool


@router.get("/indicators", response_model=list[IndicatorOut])
def indicators(_: Found) -> list[IndicatorOut]:
    """The indicator allowlist with parameter limits (for the custom strategy builder)."""
    return [
        IndicatorOut(
            name=name,
            label=spec.label,
            params=[
                ParamOut(name=k, default=p.default, lo=p.lo, hi=p.hi, integer=p.integer)
                for k, p in spec.params.items()
            ],
            outputs=list(spec.outputs),
            uses_source=spec.uses_source,
            intraday_only=spec.intraday_only,
        )
        for name, spec in REGISTRY.items()
    ]


@router.get("/defaults", response_model=list[Strategy])
def defaults(_: Found) -> list[Strategy]:
    return list(library.defaults())


class SignalOut(BaseModel):
    t: int  # candle start, epoch seconds
    kind: Literal["entry", "exit"]
    close: str


class SignalsOut(BaseModel):
    strategy_id: str
    symbol: str
    timeframe: Timeframe
    bars: int
    entries: int
    exits: int
    recent: list[SignalOut]  # newest last


@router.get("/signals", response_model=SignalsOut)
def preview_signals(
    strategy_id: Annotated[str, Query(alias="id", max_length=60)],
    symbol: Annotated[str, Query(max_length=40)],
    _: Found,
    db: Db,
    timeframe: Timeframe = "1D",
) -> SignalsOut:
    strategy = library.by_id(strategy_id)
    if strategy is None:
        raise ApiError(404, "not_found", "Strategy not found.")
    if timeframe not in strategy.timeframes:
        allowed = ", ".join(strategy.timeframes)
        raise ApiError(422, "invalid_input", f"This strategy runs on {allowed} only.")
    inst = instrument(db, symbol)
    data = load_data(db, inst.token, timeframe)
    if len(data) < 2:
        raise ApiError(409, "not_enough_data", "Not enough data yet. Open the stock chart first.")
    sig = signals.evaluate(strategy, data)
    found: list[SignalOut] = []
    for i, t in enumerate(data.ts):
        close = f"{data.close[i]:.2f}"
        if sig.entry[i]:
            found.append(SignalOut(t=t, kind="entry", close=close))
        if sig.exit[i]:
            found.append(SignalOut(t=t, kind="exit", close=close))
    return SignalsOut(
        strategy_id=strategy.id,
        symbol=inst.symbol,
        timeframe=timeframe,
        bars=len(data),
        entries=sum(sig.entry),
        exits=sum(sig.exit),
        recent=found[-MAX_SIGNALS:],
    )
