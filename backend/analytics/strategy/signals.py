"""Turn a strategy's rules into entry / exit signals, one per bar (taken at the bar's close).

A condition is False while any value it needs is still warming up (None).
"""

from collections.abc import Callable
from dataclasses import dataclass

from backend.analytics import indicators as ind
from backend.analytics.indicators import Series
from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.shapes import Bars
from backend.analytics.strategy.registry import REGISTRY, Data
from backend.analytics.strategy.schema import (
    AllOf,
    Compare,
    Indicator,
    NotRule,
    PatternRule,
    Price,
    Rule,
    Strategy,
    Value,
)

Flags = list[bool]
Tri = list[bool | None]


@dataclass(frozen=True)
class Signals:
    entry: Flags
    exit: Flags


def _hhmm(ts: int) -> float:
    m = ind.minute_of_day(ts)
    return float(m // 60 * 100 + m % 60)


def _shifted(values: Series, k: int, factor: float) -> Series:
    out: Series = [None] * len(values)
    for i in range(k, len(values)):
        v = values[i - k]
        out[i] = None if v is None else v * factor
    return out


_TESTS: dict[str, Callable[[float, float], bool]] = {
    "gt": lambda a, b: a > b,
    "gte": lambda a, b: a >= b,
    "lt": lambda a, b: a < b,
    "lte": lambda a, b: a <= b,
}


class Evaluator:
    def __init__(self, data: Data) -> None:
        self.data = data
        self._cache: dict[tuple[object, ...], dict[str, Series]] = {}

    def _indicator(self, op: Indicator) -> Series:
        key = (op.name, op.source, tuple(sorted(op.params.items())))
        if key not in self._cache:
            spec = REGISTRY[op.name]
            src = self.data.source(op.source) if spec.uses_source else self.data.close
            self._cache[key] = spec.compute(self.data, src, dict(op.params))
        return self._cache[key][op.output]

    def operand(self, op: Price | Value | Indicator) -> Series:
        n = len(self.data)
        if isinstance(op, Value):
            return [op.value] * n
        if isinstance(op, Price):
            if op.field == "time":
                raw: Series = [_hhmm(t) for t in self.data.ts]
            else:
                raw = list(self.data.source(op.field))
            return _shifted(raw, op.shift, op.factor)
        return _shifted(self._indicator(op), op.shift, op.factor)

    def _compare(self, c: Compare) -> Tri:
        left, right = self.operand(c.left), self.operand(c.right)
        n = len(left)
        out: Tri = [None] * n
        if c.op in _TESTS:
            test = _TESTS[c.op]
            for i, (a, b) in enumerate(zip(left, right, strict=True)):
                if a is not None and b is not None:
                    out[i] = test(a, b)
            return out
        above = c.op == "crosses_above"
        for i in range(1, n):
            a0, b0, a1, b1 = left[i - 1], right[i - 1], left[i], right[i]
            if a0 is None or b0 is None or a1 is None or b1 is None:
                continue
            out[i] = (a0 <= b0 and a1 > b1) if above else (a0 >= b0 and a1 < b1)
        return out

    def _pattern(self, r: PatternRule) -> Tri:
        key = ("pattern", r.pattern)
        if key not in self._cache:
            p = BY_ID[r.pattern]
            d = self.data
            b = Bars(list(d.open), list(d.high), list(d.low), list(d.close))
            self._cache[key] = {"v": [1.0 if p.detect(b, i) else 0.0 for i in range(len(b))]}
        hits = self._cache[key]["v"]
        return [any(h for h in hits[max(0, i - r.within + 1) : i + 1]) for i in range(len(hits))]

    def rule(self, r: Rule) -> Tri:
        """Three-valued: None means not known yet (warm-up), so NOT never fires early."""
        if isinstance(r, Compare):
            return self._compare(r)
        if isinstance(r, PatternRule):
            return self._pattern(r)
        if isinstance(r, NotRule):
            return [None if v is None else not v for v in self.rule(r.not_)]
        if isinstance(r, AllOf):
            return [_all(col) for col in zip(*(self.rule(c) for c in r.all), strict=True)]
        return [_any(col) for col in zip(*(self.rule(c) for c in r.any), strict=True)]


def _all(values: tuple[bool | None, ...]) -> bool | None:
    if False in values:
        return False
    return None if None in values else True


def _any(values: tuple[bool | None, ...]) -> bool | None:
    if True in values:
        return True
    return None if None in values else False


def evaluate(strategy: Strategy, data: Data) -> Signals:
    ev = Evaluator(data)
    return Signals(
        entry=[v is True for v in ev.rule(strategy.entry)],
        exit=[v is True for v in ev.rule(strategy.exit)],
    )
