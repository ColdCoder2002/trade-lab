"""Strategy rules as JSON, validated by Pydantic. Rules are data only, never code.

A strategy has an entry rule and an exit rule. A rule is a comparison of two operands
(price, number, indicator output) or an all / any / not group of rules.
"""

from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.analytics.patterns.library import BY_ID as PATTERN_IDS
from backend.analytics.strategy.registry import REGISTRY, Source
from backend.analytics.strategy.risk import Breakeven, Stop, Trailing

Timeframe = Literal["1D", "1W", "1h", "15m"]
INTRADAY: frozenset[str] = frozenset({"1h", "15m"})
MAX_CONDITIONS = 30
MAX_DEPTH = 4
MAX_SHIFT = 300

PriceField = Literal["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "time"]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Price(_Model):
    """A bar value. `time` is the candle start in IST as HHMM (e.g. 930, 1430)."""

    kind: Literal["price"] = "price"
    field: PriceField = "close"
    shift: int = Field(0, ge=0, le=MAX_SHIFT)  # bars ago
    factor: float = Field(1.0, gt=0, le=100)  # multiplies the value, e.g. 1.5 x volume avg


class Value(_Model):
    kind: Literal["value"] = "value"
    value: float = Field(ge=-1e9, le=1e9)


class Indicator(_Model):
    kind: Literal["ind"] = "ind"
    name: str
    params: dict[str, int | float] = Field(default_factory=dict)
    output: str = ""  # empty = first output
    source: Source = "close"
    shift: int = Field(0, ge=0, le=MAX_SHIFT)
    factor: float = Field(1.0, gt=0, le=100)  # multiplies the value, e.g. 1.5 x volume avg

    @model_validator(mode="before")
    @classmethod
    def _normalize(cls, data: Any) -> Any:
        """Fill default params and output so stored rules are explicit."""
        if not isinstance(data, dict) or data.get("name") not in REGISTRY:
            return data
        spec = REGISTRY[data["name"]]
        params = data.get("params") or {}
        if not isinstance(params, dict):
            return data
        filled = {k: p.default for k, p in spec.params.items()} | params
        return {**data, "params": filled, "output": data.get("output") or spec.outputs[0]}

    @model_validator(mode="after")
    def _check(self) -> Self:
        spec = REGISTRY.get(self.name)
        if spec is None:
            raise ValueError(f"unknown indicator '{self.name}'")
        for key, value in self.params.items():
            p = spec.params.get(key)
            if p is None:
                raise ValueError(f"{self.name}: unknown parameter '{key}'")
            if not p.lo <= value <= p.hi:
                raise ValueError(f"{self.name}: {key} must be between {p.lo:g} and {p.hi:g}")
            if p.integer and value != int(value):
                raise ValueError(f"{self.name}: {key} must be a whole number")
        for a, b in spec.less_than:
            if self.params[a] >= self.params[b]:
                raise ValueError(f"{self.name}: {a} must be less than {b}")
        if self.output not in spec.outputs:
            raise ValueError(f"{self.name}: output must be one of {', '.join(spec.outputs)}")
        if not spec.uses_source and self.source != "close":
            raise ValueError(f"{self.name}: source cannot be changed")
        return self


Operand = Annotated[Price | Value | Indicator, Field(discriminator="kind")]

Op = Literal["gt", "gte", "lt", "lte", "crosses_above", "crosses_below"]


class Compare(_Model):
    op: Op
    left: Operand
    right: Operand

    @model_validator(mode="after")
    def _check(self) -> Self:
        if isinstance(self.left, Value) and isinstance(self.right, Value):
            raise ValueError("a condition needs at least one price or indicator")
        return self


class AllOf(_Model):
    all: list["Rule"] = Field(min_length=1, max_length=10)


class AnyOf(_Model):
    any: list["Rule"] = Field(min_length=1, max_length=10)


class NotRule(_Model):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)
    not_: "Rule" = Field(alias="not")


class PatternRule(_Model):
    """A candlestick pattern completed on this candle, or within the last `within` candles."""

    pattern: str = Field(min_length=2, max_length=40)
    within: int = Field(1, ge=1, le=10)

    @model_validator(mode="after")
    def _check(self) -> Self:
        if self.pattern not in PATTERN_IDS:
            raise ValueError(f"unknown pattern: {self.pattern}")
        return self


Rule = Compare | AllOf | AnyOf | NotRule | PatternRule

for _m in (AllOf, AnyOf, NotRule):
    _m.model_rebuild()


def children(rule: Rule) -> list[Rule]:
    if isinstance(rule, AllOf):
        return list(rule.all)
    if isinstance(rule, AnyOf):
        return list(rule.any)
    if isinstance(rule, NotRule):
        return [rule.not_]
    return []


def walk(rule: Rule, depth: int = 1) -> list[tuple[Compare, int]]:
    """Every comparison in a rule with its depth."""
    if isinstance(rule, Compare):
        return [(rule, depth)]
    return [found for c in children(rule) for found in walk(c, depth + 1)]


def _needs_intraday(op: Price | Value | Indicator) -> bool:
    if isinstance(op, Price):
        return op.field == "time"
    if isinstance(op, Indicator):
        return REGISTRY[op.name].intraday_only
    return False


class Strategy(_Model):
    schema_version: Literal[1] = 1
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$")
    name: str = Field(min_length=1, max_length=80)
    description: str = Field("", max_length=500)
    details: str = Field("", max_length=3000)  # how it works, shown on demand
    category: Literal[
        "trend", "momentum", "mean_reversion", "breakout", "volume", "intraday", "custom"
    ]
    side: Literal["long", "short"] = "long"
    timeframes: list[Timeframe] = Field(min_length=1, max_length=4)
    entry: Rule
    exit: Rule
    stop_loss: Stop | None = None
    target: Stop | None = None
    trailing: Trailing | None = None
    breakeven: Breakeven | None = None

    @model_validator(mode="after")
    def _check(self) -> Self:
        if len(set(self.timeframes)) != len(self.timeframes):
            raise ValueError("timeframes must not repeat")
        intraday_only = all(t in INTRADAY for t in self.timeframes)
        if self.side == "short" and not intraday_only:
            raise ValueError("short strategies work on intraday timeframes only (1h, 15m)")
        found = walk(self.entry) + walk(self.exit)
        if len(found) > MAX_CONDITIONS:
            raise ValueError(f"too many conditions (max {MAX_CONDITIONS})")
        if any(depth > MAX_DEPTH for _, depth in found):
            raise ValueError(f"rules nest too deep (max {MAX_DEPTH} levels)")
        if not intraday_only and any(
            _needs_intraday(op) for c, _ in found for op in (c.left, c.right)
        ):
            raise ValueError("time, VWAP and opening range need intraday timeframes (1h, 15m)")
        return self

    def to_json(self) -> dict[str, Any]:
        return self.model_dump(mode="json", by_alias=True)
