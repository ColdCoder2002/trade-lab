"""Strategy JSON rules: validation, evaluation by hand, and the built-in library."""

import math
import random
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from backend.analytics import library, signals
from backend.analytics.library import above, all_, any_, cross_down, cross_up, ind, num, px
from backend.analytics.registry import REGISTRY, Data
from backend.analytics.strategy import Compare, Strategy

J = dict[str, Any]


def make(entry: J, exit: J | None = None, **extra: Any) -> Strategy:
    raw: J = {
        "id": "test-strategy",
        "name": "Test",
        "category": "trend",
        "timeframes": ["1D"],
        "entry": entry,
        "exit": exit or above(px(), num(1e6)),
    }
    return Strategy.model_validate(raw | extra)


def entry_cmp(s: Strategy | None) -> Compare:
    assert s is not None and isinstance(s.entry, Compare)
    return s.entry


def data(closes: list[float], ts: list[int] | None = None) -> Data:
    n = len(closes)
    return Data(ts or list(range(n)), closes, closes, closes, closes, [100] * n)


# ---------- validation ----------


def test_defaults_are_filled_and_round_trip() -> None:
    s = make(cross_up(ind("ema", period=9), ind("ema")))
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
        make(above(px(), operand))


def test_unknown_fields_and_code_rejected() -> None:
    with pytest.raises(ValidationError):
        make({"op": "gt", "left": px(), "right": num(1), "code": "import os"})
    with pytest.raises(ValidationError):
        make({"op": "eval", "left": px(), "right": num(1)})
    with pytest.raises(ValidationError):
        make(above(num(1), num(2)))


def test_short_and_intraday_rules_need_intraday_timeframes() -> None:
    with pytest.raises(ValidationError, match="short"):
        make(above(px(), num(1)), side="short")
    with pytest.raises(ValidationError, match="intraday"):
        make(above(px(), ind("vwap")))
    with pytest.raises(ValidationError, match="intraday"):
        make(above(px("time"), num(930)), timeframes=["1D", "15m"])
    ok = make(above(px(), ind("vwap")), side="short", timeframes=["15m", "1h"])
    assert ok.side == "short"


def test_size_limits() -> None:
    c = above(px(), num(1))
    with pytest.raises(ValidationError, match="too many"):
        make(all_(*[all_(*[c] * 8)] * 4))
    with pytest.raises(ValidationError, match="deep"):
        make(all_(any_(all_(any_(c)))))
    with pytest.raises(ValidationError):
        make(all_(*[c] * 11))
    with pytest.raises(ValidationError):
        make(c, timeframes=["1D", "1D"])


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
    root = Path(__file__).parent.parent / "backend" / "analytics"
    for f in root.glob("*.py"):
        text = f.read_text(encoding="utf-8")
        assert "eval(" not in text and "exec(" not in text, f.name


# ---------- evaluation by hand ----------

CLOSES = [1.0, 2, 3, 2, 1, 2, 3]
# SMA 3:    -, -, 2, 2.33, 2, 1.67, 2


def test_crosses_by_hand() -> None:
    sma3 = ind("sma", period=3)
    sig = signals.evaluate(make(cross_up(px(), sma3), cross_down(px(), sma3)), data(CLOSES))
    assert sig.entry == [False, False, False, False, False, True, False]
    assert sig.exit == [False, False, False, True, False, False, False]


def test_shift_and_factor() -> None:
    rising = make(above(px(), px(shift=1)))
    assert signals.Evaluator(data(CLOSES)).operand(entry_cmp(rising).right) == [
        None,
        1,
        2,
        3,
        2,
        1,
        2,
    ]
    want = [False, True, True, False, False, True, True]
    assert signals.evaluate(rising, data(CLOSES)).entry == want
    # 2 > 1.4, 3 > 2.8, 2 > 4.2 no, 1 > 2.8 no, 2 > 1.4, 3 > 2.8
    scaled = make(above(px(), px(shift=1, factor=1.4)))
    assert signals.evaluate(scaled, data(CLOSES)).entry == want


def test_not_is_false_during_warm_up() -> None:
    s = make({"not": above(px(), ind("sma", period=3))})
    assert signals.evaluate(s, data(CLOSES)).entry == [
        False,
        False,
        False,
        True,
        True,
        False,
        False,
    ]


def test_all_any_with_unknown_values() -> None:
    assert signals._all((True, None)) is None
    assert signals._all((False, None)) is False
    assert signals._any((True, None)) is True
    assert signals._any((False, None)) is None
    s = make(any_(above(px(), num(2.5)), above(ind("sma", period=3), num(100))))
    assert signals.evaluate(s, data(CLOSES)).entry == [
        False,
        False,
        True,
        False,
        False,
        False,
        True,
    ]


def test_time_operand_is_ist_hhmm() -> None:
    t0 = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())  # 09:15 IST
    ts = [t0, t0 + 900, t0 + 5 * 3600 + 900]  # 09:15, 09:30, 14:30
    s = make(above(px("time"), num(929)), timeframes=["15m"])
    assert signals.evaluate(s, data([1.0, 1, 1], ts)).entry == [False, True, True]
    ev = signals.Evaluator(data([1.0] * 3, ts))
    assert ev.operand(entry_cmp(s).left) == [915, 930, 1430]


def test_indicator_results_are_cached() -> None:
    ev = signals.Evaluator(data(CLOSES))
    s = make(cross_up(px(), ind("sma", period=3)), cross_down(px(), ind("sma", period=3)))
    ev.rule(s.entry)
    ev.rule(s.exit)
    assert len(ev._cache) == 1


# ---------- built-in library ----------


def _synthetic(step: int, n: int, start: int, seed: int) -> Data:
    rnd = random.Random(seed)  # noqa: S311 - test data, not crypto
    ts, o, h, lo, c, v = [], [], [], [], [], []
    p = 100.0
    for i in range(n):
        p *= 1 + rnd.gauss(0, 0.01) + 0.0005 * math.sin(i / 40)
        op = p * (1 + rnd.gauss(0, 0.003))
        ts.append(start + i * step)
        o.append(op)
        h.append(max(op, p) * (1 + abs(rnd.gauss(0, 0.004))))
        lo.append(min(op, p) * (1 - abs(rnd.gauss(0, 0.004))))
        c.append(p)
        v.append(rnd.randint(1000, 9000))
    return Data(ts, o, h, lo, c, v)


def _intraday(days: int) -> Data:
    first = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())
    ts = [first + d * 86400 + k * 900 for d in range(days) for k in range(25)]
    raw = _synthetic(900, len(ts), 0, 7)
    return Data(ts, raw.open, raw.high, raw.low, raw.close, raw.volume)


def test_library_size_and_ids() -> None:
    items = library.defaults()
    assert 50 <= len(items) <= 60
    ids = [s.id for s in items]
    assert len(set(ids)) == len(ids)
    assert len({s.name for s in items}) == len(items)
    assert library.by_id("sma-50-200-cross") is not None
    assert library.by_id("missing") is None
    assert {s.category for s in items} >= {"trend", "momentum", "mean_reversion", "breakout"}


def test_every_default_strategy_fires_on_sample_data() -> None:
    daily = _synthetic(86400, 1500, 1_600_000_000, 1)
    intraday = _intraday(60)
    for s in library.defaults():
        d = intraday if s.timeframes[0] in ("15m", "1h") else daily
        sig = signals.evaluate(s, d)
        assert any(sig.entry), s.id
        assert any(sig.exit), s.id


def test_golden_cross_matches_manual_check() -> None:
    d = _synthetic(86400, 1500, 1_600_000_000, 3)
    strategy = library.by_id("sma-50-200-cross")
    assert strategy is not None
    ev = signals.Evaluator(d)
    fast, slow = ev.operand(entry_cmp(strategy).left), ev.operand(entry_cmp(strategy).right)
    manual = []
    for i in range(len(d)):
        f0, s0 = (fast[i - 1], slow[i - 1]) if i else (None, None)
        f1, s1 = fast[i], slow[i]
        ok = None not in (f0, s0, f1, s1)
        manual.append(ok and f0 <= s0 and f1 > s1)  # type: ignore[operator]
    sig = signals.evaluate(strategy, d)
    assert sig.entry == manual
    assert 1 <= sum(sig.entry) <= 20
