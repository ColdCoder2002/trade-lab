import { describe, expect, it } from "vitest";

import { align, byDay, istDay, perCandle, readPrefs, spikes, stripColor, zones, type DayDelivery } from "@/lib/delivery";

const day = (i: number) => `2026-01-${String(i + 1).padStart(2, "0")}`;

describe("byDay", () => {
  it("measures each day against the 20 days before it", () => {
    const qty = Array.from({ length: 22 }, (_, i) => (i === 21 ? 300 : 100));
    const m = byDay({ days: qty.map((_, i) => day(i)), qty, pct: qty.map(() => 50) });
    expect(m.get(day(19))?.x).toBeNull(); // not 20 days before it yet
    expect(m.get(day(20))?.x).toBe(1);
    expect(m.get(day(21))).toEqual({ qty: 300, pct: 50, x: 3 });
  });
});

describe("candles", () => {
  // 09:15 IST on 2026-01-05 is 03:45 UTC
  const t = Date.UTC(2026, 0, 5, 3, 45) / 1000;
  it("uses the IST day", () => {
    expect(istDay(t)).toBe("2026-01-05");
    expect(istDay(Date.UTC(2026, 0, 4, 19, 0) / 1000)).toBe("2026-01-05"); // 00:30 IST
  });

  const d = (x: number | null): DayDelivery => ({ qty: 1, pct: 50, x });
  const bar = (open: number, close: number, i = 0) => ({ raw: t + i * 86400, open, close });

  it("aligns by day and leaves days without figures empty", () => {
    const m = new Map([["2026-01-05", d(1)]]);
    expect(align([bar(1, 2), bar(1, 2, 1)], m)).toEqual([d(1), null]);
  });

  it("marks spikes over 2x, red on a falling day", () => {
    const bars = [bar(10, 11), bar(11, 10), bar(10, 11)];
    expect(spikes(bars, [d(2.5), d(3), d(1.9)])).toEqual([
      { i: 0, x: 2.5, down: false },
      { i: 1, x: 3, down: true },
    ]);
  });

  it("finds accumulation: 5+ high days while the price holds", () => {
    const bars = Array.from({ length: 8 }, (_, i) => bar(100 + i, 100.5 + i));
    const high = [null, 1.3, 1.5, 1.2, 1.4, 1.6, 0.9, 1.5].map((x) => (x === null ? null : d(x)));
    expect(zones(bars, high)).toEqual([false, true, true, true, true, true, false, false]);
    const falling = Array.from({ length: 6 }, (_, i) => bar(100 - i * 3, 99 - i * 3));
    expect(zones(falling, falling.map(() => d(1.5))).some(Boolean)).toBe(false);
  });

  it("colours the strip", () => {
    expect(stripColor(null, true)).toBeNull();
    expect(stripColor(d(null), true)).toBeNull();
    expect(stripColor(d(1), true)).toContain("113,113,122");
    expect(stripColor(d(2), true)).toContain("34,197,94");
    expect(stripColor(d(2), false)).toContain("239,68,68");
  });
});

describe("readPrefs", () => {
  it("defaults to off with all three views", () => {
    expect(readPrefs(null)).toEqual({ on: false, views: ["vol", "spike", "strip"] });
    expect(readPrefs("{bad")).toEqual({ on: false, views: ["vol", "spike", "strip"] });
    expect(readPrefs('{"on":true,"views":["strip","x"]}')).toEqual({ on: true, views: ["strip"] });
  });
});

describe("perCandle", () => {
  it("sums each week's days and weights the % by traded shares", () => {
    const at = (iso: string) => Date.parse(`${iso}T03:45:00Z`) / 1000; // 09:15 IST
    const weeks = [at("2026-01-05"), at("2026-01-12")].map((raw) => ({ raw, open: 1, close: 1 }));
    const d = {
      days: ["2026-01-02", "2026-01-05", "2026-01-09", "2026-01-12"],
      qty: [999, 100, 300, 50],
      pct: [10, 50, 25, 50], // traded 200 + 1200 in week 1
    };
    expect(perCandle(weeks, d)).toEqual({ days: ["2026-01-05", "2026-01-12"], qty: [400, 50], pct: [28.57, 50] });
  });
});
