"""Compact (timestamp, value) series, e.g. open interest: delta encoded, zlib compressed."""

import struct
import zlib
from array import array
from collections.abc import Iterable

_VERSION = 1
_HEADER = struct.Struct("<BI")

Point = tuple[int, int]  # (epoch seconds of the candle start, value)


def encode(points: list[Point]) -> bytes:
    cols: list[array[int]] = [array("q"), array("q")]
    prev = [0, 0]
    for p in points:
        for i in (0, 1):
            cols[i].append(p[i] - prev[i])
            prev[i] = p[i]
    body = cols[0].tobytes() + cols[1].tobytes()
    return _HEADER.pack(_VERSION, len(points)) + zlib.compress(body, 9)


def decode(blob: bytes) -> list[Point]:
    version, n = _HEADER.unpack_from(blob)
    if version != _VERSION:
        raise ValueError(f"unknown points version {version}")
    flat = array("q")
    flat.frombytes(zlib.decompress(blob[_HEADER.size :]))
    if len(flat) != 2 * n:
        raise ValueError("corrupt points")
    out: list[Point] = []
    ts = val = 0
    for i in range(n):
        ts += flat[i]
        val += flat[n + i]
        out.append((ts, val))
    return out


def merge(old: Iterable[Point], new: Iterable[Point]) -> list[Point]:
    by_ts = dict(old)
    by_ts.update(new)
    return sorted(by_ts.items())
