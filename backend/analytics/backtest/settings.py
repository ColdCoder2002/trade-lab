"""Backtest settings, validated by Pydantic (the API passes them straight in)."""

from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.analytics.strategy.risk import AtrTrail, Breakeven, Stop, Trailing
from backend.reference.brokers import DEFAULT_PROFILE, PROFILES, BrokerProfile


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Sizing(_Model):
    """How many shares to buy on each entry.

    all_in: all available cash. fixed_qty: `value` shares. fixed_amount: Rs `value`.
    pct_capital: `value`% of capital. risk: lose at most `value`% of capital at the stop.
    `compounding` sizes from current equity instead of the starting capital.
    """

    mode: Literal["all_in", "fixed_qty", "fixed_amount", "pct_capital", "risk"] = "all_in"
    value: Annotated[Decimal, Field(gt=0, le=Decimal(10) ** 10)] = Decimal(100)
    compounding: bool = True

    @model_validator(mode="after")
    def _check(self) -> Self:
        if self.mode in ("pct_capital", "risk") and self.value > 100:
            raise ValueError("percent must be 100 or less")
        if self.mode == "fixed_qty" and self.value != int(self.value):
            raise ValueError("quantity must be a whole number")
        return self


Accuracy = Literal["fast", "realistic", "precise"]


class Settings(_Model):
    capital: Annotated[Decimal, Field(gt=0, le=Decimal(10) ** 10)] = Decimal(1_000_000)
    sizing: Sizing = Sizing()
    stop_loss: Stop | None = None
    target: Stop | None = None
    trailing: Trailing | None = None
    breakeven: Breakeven | None = None
    broker: str | BrokerProfile = DEFAULT_PROFILE
    slippage_pct: Annotated[Decimal, Field(ge=0, le=2)] = Decimal("0.05")
    # fast: stops fill at their level, SL first if both hit, no slippage
    # realistic: gap-open fills, OHLC path for SL + target in one bar, slippage
    # precise: realistic, and lower-timeframe candles decide the path when stored
    accuracy: Accuracy = "realistic"
    same_bar: Literal["path", "conservative"] = "path"
    cooldown_bars: Annotated[int, Field(ge=0, le=500)] = 0  # no new entry this long after a stop
    max_hold_bars: Annotated[int | None, Field(ge=1, le=10000)] = None

    @model_validator(mode="after")
    def _check(self) -> Self:
        if isinstance(self.broker, str) and self.broker not in PROFILES:
            raise ValueError(f"unknown broker profile '{self.broker}'")
        if self.sizing.mode == "risk" and self.stop_loss is None:
            raise ValueError("risk-based sizing needs a stop-loss")
        return self

    @property
    def profile(self) -> BrokerProfile:
        return PROFILES[self.broker] if isinstance(self.broker, str) else self.broker


# form defaults for strategies without their own: stop and target start on, trailing and
# breakeven start off (when switched on: 3 x ATR(14) from +5% profit)
DEFAULT_STOP = Stop(kind="pct", value=4)
DEFAULT_TARGET = Stop(kind="pct", value=10)
DEFAULT_TRAIL = AtrTrail(value=3, atr_period=14, activation_pct=5)
DEFAULT_BREAKEVEN = Breakeven(trigger_pct=3)
