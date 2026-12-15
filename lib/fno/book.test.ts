import { describe, expect, it } from "vitest";

import { heatmap, level, limitUsed, monthLabels, type FnoDay } from "./book";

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
