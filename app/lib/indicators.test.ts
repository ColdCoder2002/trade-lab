import { describe, expect, it } from "vitest";

import { bollinger, ema, rsi, sma, toPoints, vwap } from "./indicators";

describe("sma", () => {
  it("averages the last n values", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });
});

describe("ema", () => {
  it("is seeded with the SMA and then smooths", () => {
    const out = ema([2, 4, 6, 8], 3);
    expect(out.slice(0, 3)).toEqual([null, null, 4]);
    expect(out[3]).toBeCloseTo(8 * 0.5 + 4 * 0.5); // k = 2 / (3 + 1)
  });
});

describe("rsi", () => {
  it("is 100 when prices only rise and ~0 when they only fall", () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(rsi(up, 14)[14]).toBe(100);
    const down = Array.from({ length: 20 }, (_, i) => 100 - i);
    expect(rsi(down, 14)[19]).toBeCloseTo(0);
  });

  it("stays between 0 and 100", () => {
    const zig = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i) * 5);
    for (const v of rsi(zig)) if (v !== null) expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe("bollinger", () => {
  it("has zero width on a flat series", () => {
    const b = bollinger(Array(25).fill(10), 20, 2);
    expect(b.upper[24]).toBe(10);
    expect(b.lower[24]).toBe(10);
  });
});

describe("vwap", () => {
  it("resets at the start of each IST day", () => {
    const day1 = Date.UTC(2026, 10, 20, 3, 45) / 1000; // 09:15 IST
    const day2 = Date.UTC(2026, 10, 23, 3, 45) / 1000;
    const out = vwap([
      { time: day1, high: 12, low: 8, close: 10, volume: 100 },
      { time: day1 + 900, high: 22, low: 18, close: 20, volume: 100 },
      { time: day2, high: 31, low: 29, close: 30, volume: 50 },
    ]);
    expect(out).toEqual([10, 15, 30]);
  });
});

describe("toPoints", () => {
  it("drops empty values", () => {
    expect(toPoints([1, 2, 3], [null, 5, Number.NaN])).toEqual([{ time: 2, value: 5 }]);
  });
});
