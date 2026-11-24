"""Exit protection rules: stop-loss, target, trailing stop and breakeven.

Strategies carry defaults; a backtest request can override each one.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Stop(_Model):
    """Distance from the entry: percent, price points, or a multiple of ATR."""

    kind: Literal["pct", "points", "atr"]
    value: float = Field(gt=0, le=10000)
    atr_period: Annotated[int, Field(ge=1, le=200)] = 14


class _Trail(_Model):
    activation_pct: Annotated[float, Field(ge=0, le=100)] = (
        0  # start trailing after this much profit
    )
    basis: Literal["high", "close"] = "high"  # trail from the best high (low) or close


class PctTrail(_Trail):
    kind: Literal["pct"] = "pct"
    value: float = Field(gt=0, le=50)


class PointsTrail(_Trail):
    kind: Literal["points"] = "points"
    value: float = Field(gt=0, le=100000)


class AtrTrail(_Trail):
    kind: Literal["atr"] = "atr"
    value: Annotated[float, Field(gt=0, le=20)] = 2
    atr_period: Annotated[int, Field(ge=1, le=200)] = 14


class IndicatorExitTrail(_Trail):
    """Exit at the next open once the close goes below (above, for shorts) a moving average."""

    kind: Literal["indicator_exit"] = "indicator_exit"
    ma: Literal["ema", "sma"] = "ema"
    period: Annotated[int, Field(ge=2, le=500)] = 20


class IndicatorLevelTrail(_Trail):
    """Use the Supertrend or Parabolic SAR line itself as the stop (hit inside the bar)."""

    kind: Literal["indicator_level"] = "indicator_level"
    level: Literal["supertrend", "psar"] = "supertrend"
    period: Annotated[int, Field(ge=1, le=200)] = 10
    mult: Annotated[float, Field(gt=0, le=10)] = 3


class StepTrail(_Trail):
    """Every `value`% of profit lifts the stop by `lift`% of the entry price."""

    kind: Literal["step"] = "step"
    value: float = Field(gt=0, le=100)
    lift: float = Field(gt=0, le=100)


Trailing = Annotated[
    PctTrail | PointsTrail | AtrTrail | IndicatorExitTrail | IndicatorLevelTrail | StepTrail,
    Field(discriminator="kind"),
]


class Breakeven(_Model):
    """Move the stop to the entry price once profit reaches `trigger_pct`."""

    trigger_pct: float = Field(gt=0, le=100)
    plus_charges: bool = False  # stop at entry + round-trip charges per share
