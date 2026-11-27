"""Candle measurements used by the pattern rules. Pure; prices as floats, index = candle."""

from dataclasses import dataclass

AVG_N = 10  # candles for the average body / range
TREND_N = 6  # candles before a pattern that set its trend


@dataclass(frozen=True)
class Bars:
    open: list[float]
    high: list[float]
    low: list[float]
    close: list[float]

    def __len__(self) -> int:
        return len(self.close)

    # --- one candle ---
    def body(self, k: int) -> float:
        return abs(self.close[k] - self.open[k])

    def rng(self, k: int) -> float:
        return self.high[k] - self.low[k]

    def top(self, k: int) -> float:
        return max(self.open[k], self.close[k])

    def bottom(self, k: int) -> float:
        return min(self.open[k], self.close[k])

    def upper(self, k: int) -> float:
        return self.high[k] - self.top(k)

    def lower(self, k: int) -> float:
        return self.bottom(k) - self.low[k]

    def mid(self, k: int) -> float:
        return (self.open[k] + self.close[k]) / 2

    def bull(self, k: int) -> bool:
        return self.close[k] > self.open[k]

    def bear(self, k: int) -> bool:
        return self.close[k] < self.open[k]

    # --- against recent candles ---
    def avg_body(self, k: int) -> float:
        lo = max(0, k - AVG_N)
        n = k - lo
        if n <= 0:
            return self.body(k) or 1e-9
        return max(sum(self.body(j) for j in range(lo, k)) / n, 1e-9)

    def avg_range(self, k: int) -> float:
        lo = max(0, k - AVG_N)
        n = k - lo
        if n <= 0:
            return self.rng(k) or 1e-9
        return max(sum(self.rng(j) for j in range(lo, k)) / n, 1e-9)

    def long(self, k: int) -> bool:
        return self.body(k) >= self.avg_body(k) * 1.1 and self.body(k) >= self.rng(k) * 0.5

    def small(self, k: int) -> bool:
        return self.body(k) <= self.avg_body(k) * 0.6

    def doji(self, k: int) -> bool:
        r = self.rng(k)
        return r > 0 and self.body(k) <= r * 0.1

    def near(self, a: float, b: float, k: int) -> bool:
        """Two prices equal for chart purposes: within 5% of the average range."""
        return abs(a - b) <= self.avg_range(k) * 0.05

    def body_gap_down(self, k: int) -> bool:
        return self.top(k) < self.bottom(k - 1)

    def body_gap_up(self, k: int) -> bool:
        return self.bottom(k) > self.top(k - 1)

    def inside_body(self, k: int, outer: int) -> bool:
        return self.top(k) <= self.top(outer) and self.bottom(k) >= self.bottom(outer)

    # --- trend before the pattern (first candle at `start`) ---
    def trend(self, start: int) -> str:
        """ "down" / "up" / "flat" over the TREND_N closes before `start`."""
        if start - TREND_N < 0:
            return "flat"
        a = self.close[start - TREND_N]
        b = self.close[start - 1]
        if a <= 0:
            return "flat"
        move = (b - a) / a
        lows = sum(
            1 for j in range(start - TREND_N + 1, start) if self.close[j] < self.close[j - 1]
        )
        if move <= -0.015 and lows >= TREND_N // 2:
            return "down"
        if move >= 0.015 and (TREND_N - 1 - lows) >= TREND_N // 2:
            return "up"
        return "flat"
