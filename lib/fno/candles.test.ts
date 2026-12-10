import { describe, expect, it } from "vitest";

import { bucket, joinBars, joinPoints } from "./candles";

// 10 Dec 2026 09:15 IST = 03:45 UTC
const OPEN = Date.UTC(2026, 11, 10, 3, 45) / 1000;
const bar = (min: number, o: number, c: number, v = 1) => ({ t: OPEN + min * 60, o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c, v });

describe("bucket", () => {
  it("counts candles from 09:15 IST", () => {
    expect(bucket(OPEN + 14 * 60, 15)).toBe(OPEN);
    expect(bucket(OPEN + 15 * 60, 15)).toBe(OPEN + 900);
    expect(bucket(OPEN + 59 * 60, 60)).toBe(OPEN);
    expect(bucket(OPEN + 60 * 60, 60)).toBe(OPEN + 3600);
  });
});

describe("joinBars", () => {
  it("joins three 5m bars into one 15m candle", () => {
    const out = joinBars([bar(0, 10, 12), bar(5, 12, 9), bar(10, 9, 11), bar(15, 11, 13)], 15);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ t: OPEN, o: 10, h: 13, l: 8, c: 11, v: 3 });
    expect(out[1].t).toBe(OPEN + 900);
  });
  it("leaves 5m bars as they are and does not change the input", () => {
    const bars = [bar(0, 1, 2), bar(5, 2, 3)];
    expect(joinBars(bars, 5)).toBe(bars);
    joinBars(bars, 15);
    expect(bars[0].c).toBe(2);
  });
});

describe("joinPoints", () => {
  it("keeps the last value of each candle", () => {
    const pts = [0, 5, 10, 15].map((m, i) => ({ t: OPEN + m * 60, v: i }));
    expect(joinPoints(pts, 15)).toEqual([
      { t: OPEN, v: 2 },
      { t: OPEN + 900, v: 3 },
    ]);
  });
});
