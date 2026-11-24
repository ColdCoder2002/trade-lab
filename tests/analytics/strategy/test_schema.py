"""Strategy JSON validation."""

import math
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from backend.analytics.strategy.library import above, all_, any_, cross_up, ind, num, px
from backend.analytics.strategy.registry import REGISTRY, Data
from backend.analytics.strategy.schema import Strategy
from tests.helpers import J, make_strategy


def test_defaults_are_filled_and_round_trip() -> None:
    s = make_strategy(cross_up(ind("ema", period=9), ind("ema")))
    right = s.to_json()["entry"]["right"]
    assert right["params"] == {"period": 20} and right["output"] == "value"
    assert Strategy.model_validate(s.to_json()) == s


@pytest.mark.parametrize(
    ("operand", "message"),
    [
        (ind("nope"), "unknown indicator"),
        (ind("ema", length=5), "unknown parameter"),
        (ind("ema", period=0), "between"),
        (ind("ema", period=2.5), "whole number"),
        (ind("macd", fast=30, slow=10), "less than"),
        (ind("macd", "line"), "output must be"),
        (ind("atr", source="high"), "source cannot"),
    ],
)
def test_bad_indicators_rejected(operand: J, message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        make_strategy(above(px(), operand))


def test_unknown_fields_and_code_rejected() -> None:
    with pytest.raises(ValidationError):
        make_strategy({"op": "gt", "left": px(), "right": num(1), "code": "import os"})
    with pytest.raises(ValidationError):
        make_strategy({"op": "eval", "left": px(), "right": num(1)})
    with pytest.raises(ValidationError):
        make_strategy(above(num(1), num(2)))


def test_short_and_intraday_rules_need_intraday_timeframes() -> None:
    with pytest.raises(ValidationError, match="short"):
        make_strategy(above(px(), num(1)), side="short")
    with pytest.raises(ValidationError, match="intraday"):
        make_strategy(above(px(), ind("vwap")))
    with pytest.raises(ValidationError, match="intraday"):
        make_strategy(above(px("time"), num(930)), timeframes=["1D", "15m"])
    ok = make_strategy(above(px(), ind("vwap")), side="short", timeframes=["15m", "1h"])
    assert ok.side == "short"


def test_size_limits() -> None:
    c = above(px(), num(1))
    with pytest.raises(ValidationError, match="too many"):
        make_strategy(all_(*[all_(*[c] * 8)] * 4))
    with pytest.raises(ValidationError, match="deep"):
        make_strategy(all_(any_(all_(any_(c)))))
    with pytest.raises(ValidationError):
        make_strategy(all_(*[c] * 11))
    with pytest.raises(ValidationError):
        make_strategy(c, timeframes=["1D", "1D"])


def test_registry_specs_are_consistent() -> None:
    closes = [100 + 10 * math.sin(i / 5) for i in range(300)]
    start = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())
    d = Data([start + 900 * i for i in range(300)], closes, closes, closes, closes, [10] * 300)
    for name, spec in REGISTRY.items():
        params = {k: p.default for k, p in spec.params.items()}
        for k, p in spec.params.items():
            assert p.lo <= p.default <= p.hi, (name, k)
        out = spec.compute(d, d.close, params)
        assert tuple(out) == spec.outputs or set(out) == set(spec.outputs), name
        assert all(len(v) == len(d) for v in out.values()), name


def test_analytics_never_runs_code() -> None:
    root = Path(__file__).parents[3] / "backend"
    for f in root.rglob("*.py"):
        text = f.read_text(encoding="utf-8")
        assert "eval(" not in text and "exec(" not in text, f.name
