import { describe, expect, it } from "vitest";

import { arcs, chartPoints, inRange, nearest, plot, verdict } from "@/lib/paper/analysis";

const pt = (day: string, invested: number, value: number) => ({ day, invested: String(invested), value: String(value) });

describe("portfolio analysis helpers", () => {
  it("cuts the series to a range counted back from the last day", () => {
    const pts = [pt("2025-10-01", 1, 1), pt("2026-05-20", 1, 1), pt("2026-06-01", 1, 1), pt("2026-11-26", 1, 1)];
    expect(inRange(pts, "6M").map((p) => p.day)).toEqual(["2026-06-01", "2026-11-26"]);
    expect(inRange(pts, "All")).toHaveLength(4);
    expect(inRange([], "1M")).toEqual([]);
  });

  it("puts both lines on one padded scale", () => {
    const p = plot([pt("a", 100, 90), pt("b", 100, 110)], 100, 50);
    expect(p?.xs).toEqual([0, 100]);
    // Range 90..110 padded by 1.6 each side: 110 sits near the top, 90 near the bottom, 100 in the middle.
    expect(p?.yInvested).toEqual([25, 25]);
    expect(p!.yValue[0]).toBeGreaterThan(45);
    expect(p!.yValue[1]).toBeLessThan(5);
    expect(plot([pt("a", 1, 1)], 100, 50)).toBeNull();
    expect(nearest([0, 50, 100], 70)).toBe(1);
  });

  it("draws donut arcs with gaps and a full ring for one segment", () => {
    const two = arcs([1, 1], 50, 30);
    expect(two).toHaveLength(2);
    expect(two[0].startsWith("M")).toBe(true);
    expect(arcs([1], 50, 30)[0]).toContain("A50,50 0 1 1");
    expect(arcs([0, 0], 50, 30)).toEqual([]);
    expect(arcs([2, 0], 50, 30)[1]).toBe("");
  });

  it("says who did better, by XIRR when both have it, else by simple return", () => {
    expect(verdict({ xirr: "-3.66", absolute: "-18" }, { xirr: "4.67", absolute: "5" })).toEqual({ text: "NIFTY 50 has outperformed your portfolio by 8.33%", good: false });
    expect(verdict({ xirr: null, absolute: "2.00" }, { xirr: null, absolute: "1.50" })?.text).toBe("Your portfolio has outperformed NIFTY 50 by 0.50%");
    expect(verdict({ xirr: null, absolute: null }, { xirr: null, absolute: "1" })).toBeNull();
  });
});

describe("1D / 1W points", () => {
  it("uses 15-minute values for 1D (last session) and 1W (all five)", () => {
    const t = (iso: string, value: number) => ({ ts: Date.parse(iso) / 1000, invested: "100", value: String(value) });
    const ticks = [t("2026-11-25T03:45:00Z", 101), t("2026-11-26T03:45:00Z", 102), t("2026-11-26T04:00:00Z", 103)];
    const day = chartPoints([], ticks, "1D");
    expect(day.map((p) => p.value)).toEqual(["102", "103"]);
    expect(day[0].label).toBe("26 Nov, 09:15");
    expect(chartPoints([], ticks, "1W")).toHaveLength(3);
    expect(chartPoints([{ day: "2026-11-26", invested: "1", value: "2" }], [], "1Y")[0].label).toBe("26 Nov 2026");
    expect(chartPoints([], [], "1D")).toEqual([]);
  });
});
