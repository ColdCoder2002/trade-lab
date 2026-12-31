import { describe, expect, it } from "vitest";

import {
  autoShown,
  capitalPct,
  capitalUsed,
  heatmap,
  inRange,
  rangeStart,
  level,
  limitUsed,
  monthLabels,
  type FnoCalls,
  type FnoDay,
} from "./book";

const day = (d: string, net: number, trades = 1): FnoDay => ({ day: d, net: String(net), trades, wins: net > 0 ? 1 : 0 });

describe("heatmap", () => {
  it("bigger profit = darker green, bigger loss = darker red", () => {
    expect(level(null, 1000)).toBe(0);
    expect(level(0, 1000)).toBe(0);
    expect(level(1000, 1000)).toBe(4);
    expect(level(100, 1000)).toBe(1);
    expect(level(600, 1000)).toBe(3);
    expect(level(-1000, 1000)).toBe(-4);
    expect(level(-260, 1000)).toBe(-2);
  });

  it("lays the days out Monday-Friday, one column per week", () => {
    // Tue 1 Dec 2026 ... Tue 15 Dec 2026
    const weeks = heatmap([day("2026-12-01", 500), day("2026-12-14", -2000)], "2026-12-01", "2026-12-15");
    expect(weeks).toHaveLength(3);
    expect(weeks[0].map((c) => c.day)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(weeks[0][1]).toMatchObject({ net: 500, level: 1 });
    expect(weeks[2][0]).toMatchObject({ day: "2026-12-14", net: -2000, level: -4 });
    expect(weeks[2][2]).toMatchObject({ day: "2026-12-16", future: true, net: null });
    expect(monthLabels(weeks)).toEqual(["Nov", "Dec", null]);
  });
});

describe("limits", () => {
  it("shows how much of a loss limit is used", () => {
    expect(limitUsed("-5000", "10000")).toBe(50);
    expect(limitUsed("3000", "10000")).toBe(0);
    expect(limitUsed("-15000", "10000")).toBe(100);
  });
});

describe("capital", () => {
  it("is price x quantity, both sides", () => {
    expect(capitalUsed("120.45", 195)).toBe(23487.75);
    expect(capitalUsed("100", -65)).toBe(6500);
    expect(capitalUsed(null, 65)).toBe(0);
  });
  it("shows the share of the trading capital", () => {
    expect(capitalPct(23487.75, "500000.00")).toBe(4.7);
    expect(capitalPct(10, 0)).toBe(0);
  });
});

describe("heatmap range", () => {
  it("starts 1 month to 1 year back", () => {
    expect(rangeStart("1m", "2026-12-15")).toBe("2026-11-15");
    expect(rangeStart("3m", "2026-12-15")).toBe("2026-09-15");
    expect(rangeStart("1y", "2026-12-15")).toBe("2025-12-16");
  });
  it("keeps only the days inside and counts them", () => {
    const r = inRange([day("2026-11-30", 50), day("2026-12-01", 100), day("2026-12-02", -20), day("2026-12-03", 0)], "2026-12-01", "2026-12-03");
    expect(r.days.map((d) => d.day)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect([r.green, r.red]).toEqual([1, 1]);
  });
});

it("auto switches: Telegram-on strategies and your own show first", () => {
  const d = { switches: [{ key: "a", name: "A", alerts: true }, { key: "b", name: "B", alerts: false }, { key: "c", name: "C", alerts: false }], auto: ["c"] } as unknown as FnoCalls;
  expect(autoShown(d).map((s) => s.key)).toEqual(["a", "c"]);
});
