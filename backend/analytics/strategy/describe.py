"""Strategy rules as plain text, and which conditions were true on a given candle."""

from backend.analytics.patterns.library import BY_ID
from backend.analytics.strategy.registry import REGISTRY
from backend.analytics.strategy.schema import (
    AllOf,
    AnyOf,
    Compare,
    Indicator,
    NotRule,
    PatternRule,
    Price,
    Rule,
    Value,
)
from backend.analytics.strategy.signals import Evaluator

OPS = {
    "gt": "is above",
    "gte": "is at or above",
    "lt": "is below",
    "lte": "is at or below",
    "crosses_above": "crossed above",
    "crosses_below": "crossed below",
}
FIELDS = {
    "open": "Open",
    "high": "High",
    "low": "Low",
    "close": "Close",
    "volume": "Volume",
    "hl2": "(High+Low)/2",
    "hlc3": "Typical price",
    "ohlc4": "OHLC average",
    "time": "Time",
}


def _num(v: float | None, time: bool = False) -> str:
    if v is None:
        return "n/a"
    if time:
        return f"{int(v) // 100:02d}:{int(v) % 100:02d}"
    return f"{v:,.2f}".rstrip("0").rstrip(".") if abs(v) < 1e6 else f"{v:,.0f}"


def operand(op: Price | Value | Indicator) -> str:
    if isinstance(op, Value):
        return _num(op.value)
    if isinstance(op, Price):
        text = FIELDS[op.field]
    else:
        spec = REGISTRY[op.name]
        params = ", ".join(_num(float(v)) for v in op.params.values())
        text = f"{spec.label}({params})" if params else spec.label
        if len(spec.outputs) > 1:
            text += f" {op.output.replace('_', ' ')}"
        if op.source != "close":
            text += f" of {FIELDS[op.source].lower()}"
    if op.shift:
        text += f" {op.shift} bar{'s' if op.shift > 1 else ''} ago"
    if op.factor != 1:
        text = f"{_num(op.factor)} x {text}"
    return text


def _is_time(c: Compare) -> bool:
    return any(isinstance(o, Price) and o.field == "time" for o in (c.left, c.right))


def compare(c: Compare, ev: Evaluator | None = None, i: int | None = None) -> str:
    """'RSI(14) crossed above 30 (28.3 -> 32.3 vs 30)' when values are given."""
    text = f"{operand(c.left)} {OPS[c.op]} {operand(c.right)}"
    if ev is None or i is None:
        return text
    t = _is_time(c)
    left, right = ev.operand(c.left), ev.operand(c.right)
    if c.op.startswith("crosses") and i > 0:
        lv = f"{_num(left[i - 1], t)} -> {_num(left[i], t)}"
        rv = (
            _num(right[i], t)
            if isinstance(c.right, Value)
            else f"{_num(right[i - 1], t)} -> {_num(right[i], t)}"
        )
        return f"{text} ({lv}; {rv})"
    if isinstance(c.right, Value):
        return f"{text} ({_num(left[i], t)})"
    return f"{text} ({_num(left[i], t)} vs {_num(right[i], t)})"


def why(rule: Rule, ev: Evaluator, i: int) -> list[str]:
    """The conditions that were true on candle i, with their values."""
    if isinstance(rule, Compare):
        return [compare(rule, ev, i)] if ev.rule(rule)[i] else []
    if isinstance(rule, PatternRule):
        name = BY_ID[rule.pattern].name
        return [f"{name} candle pattern"] if ev.rule(rule)[i] else []
    if isinstance(rule, NotRule):
        return [f"not: {compare(rule.not_, ev, i)}"] if isinstance(rule.not_, Compare) else []
    parts = rule.all if isinstance(rule, AllOf) else rule.any if isinstance(rule, AnyOf) else []
    return [line for p in parts for line in why(p, ev, i)]
