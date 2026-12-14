import { describe, expect, it } from "vitest";

import { chartTime, type Ohlcv } from "./chart-theme";
import { bucketStart, foldTick, periodOf } from "./live-bar";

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

  it("starts today's daily candle when the stored ones end yesterday", () => {
    const day = 86400;
    const b = foldTick(bar(at(0, 0) - day), 103, at(11, 47), "1d");
    expect(b).toMatchObject({ raw: at(0, 0), open: 103, close: 103, volume: 0 });
    // after the close nothing new is started (the evening job stores today's candle)
    expect(foldTick(bar(at(0, 0) - day), 103, at(16, 0), "1d")).toBeNull();
  });

  it("takes today's open, high and low from the live quote", () => {
    const day = 86400;
    const b = foldTick(bar(at(0, 0) - day), 103, at(11, 47), "1d", { open: 110, high: 112, low: 101 });
    expect(b).toMatchObject({ raw: at(0, 0), open: 110, high: 112, low: 101, close: 103 });
    // a weekly candle keeps its own open and widens to today's range
    const w = foldTick(bar(at(0, 0) - 3 * day), 103, at(11, 47), "1w", { open: 110, high: 112, low: 95 });
    expect(w).toMatchObject({ open: 100, high: 112, low: 95, close: 103 });
  });

  it("starts a weekly candle only in a new week", () => {
    const day = 86400;
    const monday = at(0, 0) - 3 * day; // 7 Dec
    expect(foldTick(bar(monday), 104, at(11, 47), "1w")).toMatchObject({ raw: monday, close: 104 });
    const next = foldTick(bar(monday), 104, at(11, 47) + 4 * day, "1w"); // Mon 14 Dec
    expect(next).toMatchObject({ raw: at(0, 0) + 4 * day, open: 104 });
    expect(periodOf(at(11, 47), "1w")).toBe("2026-12-07");
    expect(periodOf(at(11, 47), "1mo")).toBe("2026-12");
  });

  it("moves only the close of a daily candle and ignores bad prices", () => {
    expect(foldTick(bar(at(0, 0)), 97, at(11, 47), "1d")).toMatchObject({ open: 100, low: 97, close: 97 });
    expect(foldTick(bar(at(11, 45)), 0, at(11, 47), "5m")).toBeNull();
  });
});
