import { describe, expect, it } from "vitest";

import { chartTime, type Ohlcv } from "./chart-theme";
import { bucketStart, foldTick } from "./live-bar";

// 10 Dec 2026, IST
const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 10, h, m, s) / 1000 - 19800;
const bar = (raw: number, o = 100): Ohlcv => ({ time: chartTime(raw), raw, open: o, high: o + 2, low: o - 2, close: o, volume: 5 });

describe("bucketStart", () => {
  it("counts candles from 09:15 IST", () => {
    expect(bucketStart(at(11, 47, 30), "5m")).toBe(at(11, 45));
    expect(bucketStart(at(11, 47, 30), "15m")).toBe(at(11, 45));
    expect(bucketStart(at(11, 47, 30), "1h")).toBe(at(11, 15));
    expect(bucketStart(at(9, 10), "5m")).toBeNull();
    expect(bucketStart(at(11, 47), "1d")).toBeNull();
  });
});

describe("foldTick", () => {
  it("moves the running candle", () => {
    const b = foldTick(bar(at(11, 45)), 105, at(11, 47), "5m");
    expect(b).toMatchObject({ raw: at(11, 45), open: 100, high: 105, low: 98, close: 105, volume: 5 });
  });

  it("starts the next candle when its time came", () => {
    const b = foldTick(bar(at(11, 45)), 99, at(11, 50, 2), "5m");
    expect(b).toMatchObject({ raw: at(11, 50), open: 99, high: 99, low: 99, close: 99, volume: 0 });
  });

  it("moves only the close of a daily candle and ignores bad prices", () => {
    expect(foldTick(bar(at(0, 0)), 97, at(11, 47), "1d")).toMatchObject({ open: 100, low: 97, close: 97 });
    expect(foldTick(bar(at(11, 45)), 0, at(11, 47), "5m")).toBeNull();
  });
});
