from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from backend.services import series
from backend.services.series import Bar

IST = ZoneInfo("Asia/Kolkata")


def ts(s: str) -> int:
    return int(datetime.fromisoformat(s).replace(tzinfo=IST).timestamp())


def bar(when: str, o: int, h: int, low: int, c: int, v: int = 10) -> Bar:
    return Bar(ts(when), o, h, low, c, v)


def test_paise_round_trip_is_exact() -> None:
    assert series.to_paise(1450.5) == 145050
    assert series.to_paise("2455.35") == 245535
    assert series.to_paise(0.05) == 5
    assert series.paise_str(145050) == "1450.50"
    assert series.paise_str(5) == "0.05"
    assert series.paise_str(-1205) == "-12.05"


def test_parse_angel_row() -> None:
    b = series.parse_angel_row(["2024-03-01T09:15:00+05:30", 2450.1, 2460.55, 2440, 2455.35, 99])
    assert b == Bar(ts("2024-03-01T09:15:00"), 245010, 246055, 244000, 245535, 99)


def test_encode_decode_round_trip() -> None:
    bars = [
        Bar(1_700_000_000 + i * 900, 10000 + i, 10050 + i, 9990 - i, 10020, i * 7)
        for i in range(500)
    ]
    blob = series.encode(bars)
    assert series.decode(blob) == bars
    assert len(blob) < 500 * 48 / 4  # compresses well


def test_decode_rejects_unknown_version() -> None:
    blob = bytearray(series.encode([Bar(1, 1, 1, 1, 1, 1)]))
    blob[0] = 99
    with pytest.raises(ValueError):
        series.decode(bytes(blob))


def test_merge_replaces_same_timestamp_and_sorts() -> None:
    a = [Bar(1, 1, 1, 1, 1, 1), Bar(3, 3, 3, 3, 3, 3)]
    b = [Bar(3, 9, 9, 9, 9, 9), Bar(2, 2, 2, 2, 2, 2)]
    assert [x.ts for x in series.merge(a, b)] == [1, 2, 3]
    assert series.merge(a, b)[-1].o == 9


def test_hourly_and_4h_buckets_align_to_0915() -> None:
    quarters = [
        bar("2026-11-20T09:15", 100, 110, 95, 105),
        bar("2026-11-20T09:30", 105, 120, 100, 115),
        bar("2026-11-20T09:45", 115, 116, 90, 92),
        bar("2026-11-20T10:00", 92, 99, 91, 98),
        bar("2026-11-20T10:15", 98, 101, 97, 100),
        bar("2026-11-20T15:15", 100, 102, 99, 101),
    ]
    hourly = series.intraday(quarters, 60)
    assert [series.ist(b.ts).strftime("%H:%M") for b in hourly] == ["09:15", "10:15", "15:15"]
    assert hourly[0] == Bar(ts("2026-11-20T09:15"), 100, 120, 90, 98, 40)
    four = series.intraday(quarters, 240)
    assert [series.ist(b.ts).strftime("%H:%M") for b in four] == ["09:15", "13:15"]


def test_buckets_never_cross_days() -> None:
    bars = [bar("2026-11-19T15:15", 1, 1, 1, 1), bar("2026-11-20T09:15", 2, 2, 2, 2)]
    assert len(series.intraday(bars, 240)) == 2


def test_weekly_and_monthly() -> None:
    days = [
        bar("2026-10-29T00:00", 10, 12, 9, 11),  # Thu
        bar("2026-10-30T00:00", 11, 15, 10, 14),  # Fri
        bar("2026-11-02T00:00", 14, 14, 8, 9),  # Mon (new week, new month)
    ]
    weeks = series.weekly(days)
    assert [(w.o, w.h, w.low, w.c, w.v) for w in weeks] == [(10, 15, 9, 14, 20), (14, 14, 8, 9, 10)]
    months = series.monthly(days)
    assert [series.ist(m.ts).month for m in months] == [10, 11]
