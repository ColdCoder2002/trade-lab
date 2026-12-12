"""Compact OHLCV series: integer paise, delta encoded, zlib compressed.

One blob per (instrument, interval) keeps ~500 stocks x 5y well inside the free database tier.
"""

import struct
import zlib
from array import array
from bisect import bisect_left
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_EVEN, Decimal
from itertools import accumulate
from typing import Any
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
_VERSION = 1
_HEADER = struct.Struct("<BI")  # version, count
SESSION_START_MIN = 9 * 60 + 15  # NSE opens 09:15 IST


@dataclass(frozen=True, slots=True)
class Bar:
    ts: int  # epoch seconds (UTC) of the candle start
    o: int  # paise
    h: int
    low: int
    c: int
    v: int


def to_paise(value: Any) -> int:
    return int((Decimal(str(value)) * 100).to_integral_value(ROUND_HALF_EVEN))


def paise_str(p: int) -> str:
    """Paise as a rupee string with 2 decimals, e.g. 145050 -> '1450.50'."""
    sign = "-" if p < 0 else ""
    p = abs(p)
    return f"{sign}{p // 100}.{p % 100:02d}"


def parse_angel_row(row: list[Any]) -> Bar:
    ts, o, h, low, c, v = row[:6]
    stamp = int(datetime.fromisoformat(str(ts)).timestamp())
    return Bar(stamp, to_paise(o), to_paise(h), to_paise(low), to_paise(c), int(v or 0))


def encode(bars: list[Bar]) -> bytes:
    cols: list[array[int]] = [array("q") for _ in range(6)]
    prev = [0] * 6
    for b in bars:
        vals = (b.ts, b.o, b.h, b.low, b.c, b.v)
        for i, v in enumerate(vals):
            cols[i].append(v - prev[i])
            prev[i] = v
    body = b"".join(c.tobytes() for c in cols)
    return _HEADER.pack(_VERSION, len(bars)) + zlib.compress(body, 9)


def decode(blob: bytes) -> list[Bar]:
    version, n = _HEADER.unpack_from(blob)
    if version != _VERSION:
        raise ValueError(f"unknown series version {version}")
    raw = zlib.decompress(blob[_HEADER.size :])
    flat = array("q")
    flat.frombytes(raw)
    if len(flat) != 6 * n:
        raise ValueError("corrupt series")
    cols = []
    for i in range(6):
        acc = 0
        col = []
        for d in flat[i * n : (i + 1) * n]:
            acc += d
            col.append(acc)
        cols.append(col)
    return [Bar(*vals) for vals in zip(*cols, strict=True)]


def timestamps(blob: bytes) -> list[int]:
    """Only the candle start times (fast: no Bar objects)."""
    version, n = _HEADER.unpack_from(blob)
    if version != _VERSION:
        raise ValueError(f"unknown series version {version}")
    flat = array("q")
    flat.frombytes(zlib.decompress(blob[_HEADER.size :]))
    return list(accumulate(flat[:n]))


def decode_window(blob: bytes, start: int, end: int) -> list[Bar]:
    """Only the bars with start <= ts < end: the running sums run in C, and Bar objects are
    made for the window alone (a 1-minute series since 2021 holds ~550k bars)."""
    version, n = _HEADER.unpack_from(blob)
    if version != _VERSION:
        raise ValueError(f"unknown series version {version}")
    flat = array("q")
    flat.frombytes(zlib.decompress(blob[_HEADER.size :]))
    if len(flat) != 6 * n:
        raise ValueError("corrupt series")
    ts = list(accumulate(flat[:n]))
    i, j = bisect_left(ts, start), bisect_left(ts, end)
    if i >= j:
        return []
    cols = [ts[i:j]] + [list(accumulate(flat[k * n : k * n + j]))[i:] for k in range(1, 6)]
    return [Bar(*vals) for vals in zip(*cols, strict=True)]


def merge(old: Iterable[Bar], new: Iterable[Bar]) -> list[Bar]:
    """Union by timestamp; new bars replace old ones with the same start."""
    by_ts = {b.ts: b for b in old}
    by_ts.update({b.ts: b for b in new})
    return [by_ts[t] for t in sorted(by_ts)]


def since(bars: list[Bar], min_ts: int) -> list[Bar]:
    return [b for b in bars if b.ts >= min_ts]


def _combine(group: list[Bar]) -> Bar:
    return Bar(
        ts=group[0].ts,
        o=group[0].o,
        h=max(b.h for b in group),
        low=min(b.low for b in group),
        c=group[-1].c,
        v=sum(b.v for b in group),
    )


def _bucketed(bars: list[Bar], key: Callable[[Bar], object]) -> list[Bar]:
    out: list[Bar] = []
    group: list[Bar] = []
    current: object = None
    for b in bars:
        k = key(b)
        if group and k != current:
            out.append(_combine(group))
            group = []
        current = k
        group.append(b)
    if group:
        out.append(_combine(group))
    return out


def ist(ts: int) -> datetime:
    return datetime.fromtimestamp(ts, UTC).astimezone(IST)


def intraday(bars: list[Bar], minutes: int) -> list[Bar]:
    """Group intraday bars into N-minute candles aligned to the 09:15 session start.
    Each candle is stamped with its bucket start (09:15, 13:15, ...)."""

    def key(b: Bar) -> int:
        since_open = (b.ts - day_start_ts(b.ts)) // 60 - SESSION_START_MIN
        return day_start_ts(b.ts) + (SESSION_START_MIN + (since_open // minutes) * minutes) * 60

    out = _bucketed(bars, key)
    return [Bar(key(b), b.o, b.h, b.low, b.c, b.v) for b in out]


def weekly(daily: list[Bar]) -> list[Bar]:
    return _bucketed(daily, lambda b: ist(b.ts).isocalendar()[:2])


def monthly(daily: list[Bar]) -> list[Bar]:
    return _bucketed(daily, lambda b: (ist(b.ts).year, ist(b.ts).month))


def day_start_ts(ts: int) -> int:
    """Epoch of 00:00 IST on the day of ts."""
    t = ist(ts)
    return int(datetime(t.year, t.month, t.day, tzinfo=IST).timestamp())


def days_ago_ts(now: datetime, days: int) -> int:
    return int((now - timedelta(days=days)).timestamp())
