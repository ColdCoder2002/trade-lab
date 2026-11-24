from datetime import UTC, date, datetime
from decimal import Decimal

from backend.analytics.backtest.corporate import adjust, detect_splits
from backend.analytics.backtest.types import Candle

D = Decimal
T0 = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())


def c(i: int, o: float, cl: float, v: int = 100) -> Candle:
    return Candle(T0 + i * 86400, D(str(o)), D(str(max(o, cl))), D(str(min(o, cl))), D(str(cl)), v)


def test_detects_split_and_bonus_gaps() -> None:
    rows = [c(0, 1000, 1000), c(1, 502, 505), c(2, 505, 510), c(3, 340, 345), c(4, 300, 290)]
    flags = detect_splits(rows)
    # 1000 / 502 ~ 2 (1:2 split); 510 / 340 = 1.5 (2:1 bonus); 345 / 300 = 1.15 is a normal fall
    assert [(f.ts, f.ratio) for f in flags] == [(rows[1].ts, D(2)), (rows[3].ts, D("1.5"))]


def test_adjust_divides_older_candles() -> None:
    rows = [c(0, 1000, 1000, 50), c(1, 500, 505, 100)]
    out = adjust(rows, ((date(2026, 1, 6), D(2)),))
    assert (out[0].open, out[0].close, out[0].volume) == (D(500), D(500), 100)
    assert out[1] == rows[1]
    assert detect_splits(out) == []
    assert adjust(rows, ()) is rows
