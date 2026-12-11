import { describe, expect, it } from "vitest";

import { chartLines, dayLabel, DEFAULT_ON, parseGroups, untilNextBar, type FnoLevels } from "./levels";

const DATA: FnoLevels = {
  session: "2026-01-05",
  levels: [
    { kind: "PDH", price: "26055.00" },
    { kind: "ORH", price: "26085.00" },
    { kind: "P", price: "26016.67" },
    { kind: "VWAP", price: "26075.00" },
    { kind: "SWING_H", price: "26110.00" },
    { kind: "ROUND", price: "26000" },
  ],
  cpr: { width_pct: "0.128", narrow: true },
  day: { kind: "TREND_UP", reasons: ["Last 2 closes above the opening range", "Narrow CPR"] },
};
const OI = { support: "25800", resistance: "26300" };

describe("chart levels", () => {
  it("draws only the groups that are on, with OI from the chain", () => {
    const lines = chartLines(DATA, OI, DEFAULT_ON);
    expect(lines.map((l) => l.title)).toEqual(["PDH", "OR high", "Pivot", "VWAP", "OI resistance", "OI support"]);
    expect(lines.find((l) => l.title === "OI support")?.price).toBe(25800);
    expect(lines.find((l) => l.title === "OI support")?.color).not.toBe(lines.find((l) => l.title === "OI resistance")?.color);
  });
  it("adds swings and quiet round numbers when turned on", () => {
    const lines = chartLines(DATA, { support: null, resistance: null }, ["swings", "round"]);
    expect(lines).toEqual([
      expect.objectContaining({ title: "Swing high", price: 26110, label: true }),
      expect.objectContaining({ title: "", price: 26000, label: false }),
    ]);
  });
  it("is empty before the levels arrive", () => {
    expect(chartLines(undefined, { support: null, resistance: null }, DEFAULT_ON)).toEqual([]);
  });
  it("names the day type", () => {
    expect(dayLabel("TREND_DOWN")).toBe("Trend down");
    expect(dayLabel("FORMING")).toBe("Forming");
  });
  it("waits until just after the next 5-minute candle", () => {
    const at = Date.UTC(2026, 0, 5, 4, 7, 0); // 09:37 IST
    expect(untilNextBar(at)).toBe(3 * 60_000 + 5_000); // 09:40:05
    expect(untilNextBar(Date.UTC(2026, 0, 5, 4, 10, 0))).toBe(5 * 60_000 + 5_000);
  });
  it("reads the saved groups safely", () => {
    expect(parseGroups(null)).toEqual(DEFAULT_ON);
    expect(parseGroups("not json")).toEqual(DEFAULT_ON);
    expect(parseGroups('["vwap","nope"]')).toEqual(["vwap"]);
    expect(parseGroups("[]")).toEqual([]);
  });
});
