import { describe, expect, it } from "vitest";

import { filterMarks, marksAt, readMarkFilter, resultText } from "@/lib/patterns/mark-card";
import type { PatternMark, PatternTrade } from "@/lib/patterns/types";

const M: PatternMark[] = [
  { t: 100, pattern: "hammer", name: "Hammer", side: "bull" },
  { t: 100, pattern: "doji", name: "Doji", side: "neutral" },
  { t: 200, pattern: "evening_star", name: "Evening Star", side: "bear" },
];

const trade = (outcome: PatternTrade["outcome"], ret: number): PatternTrade => ({ entry_t: 0, entry: 100, exit_t: 1_795_737_600, exit: 105, ret, mfe: 0, mae: 0, outcome, stop: 92, target: 105, bars: 3, days: 4 });

describe("chart pattern marks", () => {
  it("shows marks by side, none when off", () => {
    expect(filterMarks(M, "off")).toEqual([]);
    expect(filterMarks(M, "all")).toHaveLength(3);
    expect(filterMarks(M, "bear").map((m) => m.pattern)).toEqual(["evening_star"]);
    expect(filterMarks(M, "neutral").map((m) => m.pattern)).toEqual(["doji"]);
  });

  it("finds every mark on the clicked candle", () => {
    expect(marksAt(M, 100).map((m) => m.name)).toEqual(["Hammer", "Doji"]);
    expect(marksAt(M, 150)).toEqual([]);
  });

  it("remembers only a known choice, default off", () => {
    expect(readMarkFilter("bull")).toBe("bull");
    expect(readMarkFilter("junk")).toBe("off");
    expect(readMarkFilter(null)).toBe("off");
  });

  it("words the result", () => {
    expect(resultText(trade("target", 5))).toMatch(/^Target hit on \d+ \w+ \d+ · \+5\.00%$/);
    expect(resultText(trade("stop", -8))).toMatch(/^Stop-loss hit on .* · -8\.00%$/);
    expect(resultText(trade("open", 2.1))).toBe("Still open · +2.10% so far");
    expect(resultText(trade("trail", 6.4))).toMatch(/^Trailing SL hit on .* · \+6\.40%$/);
    expect(resultText(trade("time", -0.5))).toMatch(/^Sold after the time limit on .* · -0\.50%$/);
  });
});
