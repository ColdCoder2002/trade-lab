"""Indicators a strategy may use: allowed params, outputs and how to compute them.

Strategies refer to indicators by name only, so this table is the full allowlist.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

from backend.analytics import indicators as ind
from backend.analytics.indicators import Series

Source = Literal["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4"]


@dataclass(frozen=True)
class Data:
    """OHLCV columns as floats (signals only; money stays in Decimal in the engine)."""

    ts: list[int]
    open: list[float]
    high: list[float]
    low: list[float]
    close: list[float]
    volume: list[int]

    def __post_init__(self) -> None:
        n = len(self.ts)
        if any(len(c) != n for c in (self.open, self.high, self.low, self.close, self.volume)):
            raise ValueError("columns must have the same length")

    def __len__(self) -> int:
        return len(self.ts)

    def source(self, name: Source) -> list[float]:
        if name == "hl2":
            return [(h + lo) / 2 for h, lo in zip(self.high, self.low, strict=True)]
        if name == "hlc3":
            return ind.typical(self.high, self.low, self.close)
        if name == "ohlc4":
            return [
                (o + h + lo + c) / 4
                for o, h, lo, c in zip(self.open, self.high, self.low, self.close, strict=True)
            ]
        if name == "volume":
            return [float(v) for v in self.volume]
        col: list[float] = getattr(self, name)
        return col


@dataclass(frozen=True)
class Param:
    default: int | float
    lo: float
    hi: float
    integer: bool = True


Params = dict[str, int | float]
Compute = Callable[[Data, list[float], Params], dict[str, Series]]


@dataclass(frozen=True)
class Spec:
    label: str
    params: dict[str, Param]
    outputs: tuple[str, ...]
    compute: Compute
    uses_source: bool = False
    intraday_only: bool = False
    less_than: tuple[tuple[str, str], ...] = field(default=())  # (a, b): a must be < b


def _i(p: Params, k: str) -> int:
    return int(p[k])


def _period(default: int, hi: int = 500) -> dict[str, Param]:
    return {"period": Param(default, 1, hi)}


def _ma(fn: Callable[[list[float], int], Series]) -> Compute:
    return lambda d, s, p: {"value": fn(s, _i(p, "period"))}


def _bands(b: ind.Bands) -> dict[str, Series]:
    return {"upper": b.upper, "mid": b.mid, "lower": b.lower}


def _bollinger(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    b = ind.bollinger(s, _i(p, "period"), p["mult"])
    return {**_bands(b), "width": ind.bb_width(b)}


def _supertrend(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    st = ind.supertrend(d.high, d.low, d.close, _i(p, "period"), p["mult"])
    return {
        "line": st.line,
        "direction": [None if u is None else 1.0 if u else -1.0 for u in st.up],
    }


def _macd(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    m = ind.macd(s, _i(p, "fast"), _i(p, "slow"), _i(p, "signal"))
    return {"macd": m.macd, "signal": m.signal, "hist": m.hist}


def _obv(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    line: Series = list(ind.obv(d.close, d.volume))
    return {"value": line, "signal": ind.ema(line, _i(p, "signal"))}


def _adx(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    r = ind.dmi(d.high, d.low, d.close, _i(p, "di_period"), _i(p, "adx_period"))
    return {"adx": r.adx, "plus": r.plus, "minus": r.minus}


def _ichimoku(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    r = ind.ichimoku(
        d.high, d.low, _i(p, "conversion"), _i(p, "base"), _i(p, "span_b"), _i(p, "displacement")
    )
    pairs = list(zip(r.span_a, r.span_b, strict=True))
    return {
        "conversion": r.conversion,
        "base": r.base,
        "span_a": r.span_a,
        "span_b": r.span_b,
        "cloud_top": [None if a is None or b is None else max(a, b) for a, b in pairs],
        "cloud_bottom": [None if a is None or b is None else min(a, b) for a, b in pairs],
    }


def _pivots(d: Data, s: list[float], p: Params) -> dict[str, Series]:
    r = ind.pivots(d.ts, d.high, d.low, d.close)
    return {"p": r.p, "r1": r.r1, "s1": r.s1, "r2": r.r2, "s2": r.s2}


_MULT = Param(2, 0.1, 10, integer=False)

REGISTRY: dict[str, Spec] = {
    # moving averages
    "sma": Spec("SMA", _period(20), ("value",), _ma(ind.sma_n), uses_source=True),
    "ema": Spec("EMA", _period(20), ("value",), _ma(ind.ema), uses_source=True),
    "wma": Spec("WMA", _period(20), ("value",), _ma(ind.wma), uses_source=True),
    "hma": Spec("Hull MA", _period(20), ("value",), _ma(ind.hma), uses_source=True),
    "dema": Spec("DEMA", _period(20, 200), ("value",), _ma(ind.dema), uses_source=True),
    "tema": Spec("TEMA", _period(20, 150), ("value",), _ma(ind.tema), uses_source=True),
    "vwma": Spec(
        "VWMA",
        _period(20),
        ("value",),
        lambda d, s, p: {"value": ind.vwma(s, d.volume, _i(p, "period"))},
        uses_source=True,
    ),
    # bands and channels
    "bollinger": Spec(
        "Bollinger Bands",
        {"period": Param(20, 2, 500), "mult": _MULT},
        ("upper", "mid", "lower", "width"),
        _bollinger,
        uses_source=True,
    ),
    "keltner": Spec(
        "Keltner Channel",
        {"period": Param(20, 1, 500), "mult": _MULT, "atr_period": Param(10, 1, 200)},
        ("upper", "mid", "lower"),
        lambda d, s, p: _bands(
            ind.keltner(d.high, d.low, d.close, _i(p, "period"), p["mult"], _i(p, "atr_period"))
        ),
    ),
    "donchian": Spec(
        "Donchian Channel",
        _period(20),
        ("upper", "mid", "lower"),
        lambda d, s, p: _bands(ind.donchian(d.high, d.low, _i(p, "period"))),
    ),
    "highest": Spec(
        "Highest",
        _period(20, 1000),
        ("value",),
        lambda d, s, p: {"value": ind.highest(s, _i(p, "period"))},
        uses_source=True,
    ),
    "lowest": Spec(
        "Lowest",
        _period(20, 1000),
        ("value",),
        lambda d, s, p: {"value": ind.lowest(s, _i(p, "period"))},
        uses_source=True,
    ),
    "stdev": Spec(
        "Standard Deviation",
        _period(20),
        ("value",),
        lambda d, s, p: {"value": ind.stdev(s, _i(p, "period"))},
        uses_source=True,
    ),
    # trend
    "supertrend": Spec(
        "Supertrend",
        {"period": Param(10, 1, 200), "mult": Param(3, 0.1, 10, integer=False)},
        ("line", "direction"),
        _supertrend,
    ),
    "psar": Spec(
        "Parabolic SAR",
        {
            "start": Param(0.02, 0.001, 1, integer=False),
            "increment": Param(0.02, 0.001, 1, integer=False),
            "maximum": Param(0.2, 0.01, 1, integer=False),
        },
        ("value",),
        lambda d, s, p: {
            "value": ind.psar(d.high, d.low, d.close, p["start"], p["increment"], p["maximum"])
        },
    ),
    "adx": Spec(
        "ADX / DMI",
        {"di_period": Param(14, 1, 200), "adx_period": Param(14, 1, 200)},
        ("adx", "plus", "minus"),
        _adx,
    ),
    "aroon": Spec(
        "Aroon",
        _period(14, 200),
        ("up", "down"),
        lambda d, s, p: (lambda a: {"up": a.up, "down": a.down})(
            ind.aroon(d.high, d.low, _i(p, "period"))
        ),
    ),
    "ichimoku": Spec(
        "Ichimoku Cloud",
        {
            "conversion": Param(9, 1, 200),
            "base": Param(26, 1, 200),
            "span_b": Param(52, 1, 400),
            "displacement": Param(26, 1, 200),
        },
        ("conversion", "base", "span_a", "span_b", "cloud_top", "cloud_bottom"),
        _ichimoku,
    ),
    "macd": Spec(
        "MACD",
        {"fast": Param(12, 1, 200), "slow": Param(26, 2, 400), "signal": Param(9, 1, 200)},
        ("macd", "signal", "hist"),
        _macd,
        uses_source=True,
        less_than=(("fast", "slow"),),
    ),
    # oscillators
    "rsi": Spec(
        "RSI",
        _period(14, 200),
        ("value",),
        lambda d, s, p: {"value": ind.rsi(s, _i(p, "period"))},
        uses_source=True,
    ),
    "stochastic": Spec(
        "Stochastic",
        {"k_period": Param(14, 1, 200), "k_smooth": Param(1, 1, 50), "d_smooth": Param(3, 1, 50)},
        ("k", "d"),
        lambda d, s, p: (lambda r: {"k": r.k, "d": r.d})(
            ind.stochastic(
                d.high, d.low, d.close, _i(p, "k_period"), _i(p, "k_smooth"), _i(p, "d_smooth")
            )
        ),
    ),
    "stoch_rsi": Spec(
        "Stochastic RSI",
        {
            "rsi_period": Param(14, 1, 200),
            "stoch_period": Param(14, 1, 200),
            "k_smooth": Param(3, 1, 50),
            "d_smooth": Param(3, 1, 50),
        },
        ("k", "d"),
        lambda d, s, p: (lambda r: {"k": r.k, "d": r.d})(
            ind.stoch_rsi(
                s, _i(p, "rsi_period"), _i(p, "stoch_period"), _i(p, "k_smooth"), _i(p, "d_smooth")
            )
        ),
        uses_source=True,
    ),
    "cci": Spec(
        "CCI",
        _period(20, 200),
        ("value",),
        lambda d, s, p: {"value": ind.cci(s, _i(p, "period"))},
        uses_source=True,
    ),
    "williams_r": Spec(
        "Williams %R",
        _period(14, 200),
        ("value",),
        lambda d, s, p: {"value": ind.williams_r(d.high, d.low, d.close, _i(p, "period"))},
    ),
    "roc": Spec(
        "Rate of Change",
        _period(9, 200),
        ("value",),
        lambda d, s, p: {"value": ind.roc(s, _i(p, "period"))},
        uses_source=True,
    ),
    "momentum": Spec(
        "Momentum",
        _period(10, 200),
        ("value",),
        lambda d, s, p: {"value": ind.momentum(s, _i(p, "period"))},
        uses_source=True,
    ),
    "awesome": Spec(
        "Awesome Oscillator",
        {"fast": Param(5, 1, 100), "slow": Param(34, 2, 200)},
        ("value",),
        lambda d, s, p: {"value": ind.awesome(d.high, d.low, _i(p, "fast"), _i(p, "slow"))},
        less_than=(("fast", "slow"),),
    ),
    # volatility
    "atr": Spec(
        "ATR",
        _period(14, 200),
        ("value",),
        lambda d, s, p: {"value": ind.atr(d.high, d.low, d.close, _i(p, "period"))},
    ),
    # volume
    "mfi": Spec(
        "Money Flow Index",
        _period(14, 200),
        ("value",),
        lambda d, s, p: {"value": ind.mfi(d.high, d.low, d.close, d.volume, _i(p, "period"))},
    ),
    "obv": Spec("On Balance Volume", {"signal": Param(20, 1, 200)}, ("value", "signal"), _obv),
    "cmf": Spec(
        "Chaikin Money Flow",
        _period(20, 200),
        ("value",),
        lambda d, s, p: {"value": ind.cmf(d.high, d.low, d.close, d.volume, _i(p, "period"))},
    ),
    # intraday levels
    "vwap": Spec(
        "VWAP",
        {},
        ("value",),
        lambda d, s, p: {"value": ind.vwap(d.ts, d.high, d.low, d.close, d.volume)},
        intraday_only=True,
    ),
    "opening_range": Spec(
        "Opening Range",
        {"minutes": Param(15, 5, 120)},
        ("high", "low"),
        lambda d, s, p: (lambda r: {"high": r.high, "low": r.low})(
            ind.opening_range(d.ts, d.high, d.low, _i(p, "minutes"))
        ),
        intraday_only=True,
    ),
    "pivots": Spec("Pivot Points (classic)", {}, ("p", "r1", "s1", "r2", "s2"), _pivots),
}
