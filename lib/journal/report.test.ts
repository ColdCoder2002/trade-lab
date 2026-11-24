import { describe, expect, it } from "vitest";

import { edge, fyQuarter, gain, groupBy, scoreBand, stats } from "@/lib/journal/report";
import type { JournalEntry } from "@/lib/journal/types";

function entry(over: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 1, source: "system", side: "bull", day: "2026-11-23", symbol: "TCS", score: 72, strategies: ["a"], strategy_names: ["A"], reason: "", mood: "up",
    score_version: 2, rule_version: 1, signal_close: "100", sl_pct: "5", target_pct: "10", entry_day: "2026-11-24", entry_price: "100",
    cap: "large", bench: "NIFTY100", sector: "", sector_mood: "", atr_pct: "2.00", trail_pct: "6.00",
    r5: 300, r10: 500, r20: 1000, n5: 100, n10: 200, n20: 300, max_up: 1200, max_down: -200,
    exit_day: "2026-12-30", exit_price: "125", exit_ret: 2500, exit_reason: "TRAIL", held: 26, status: "done",
    ...over,
  };
}

describe("journal report", () => {
  it("measures gains in the suggested direction and against the Nifty", () => {
    expect(gain(entry(), 20)).toBe(10);
    expect(edge(entry(), 20)).toBe(7);
    const short = entry({ side: "bear", r20: -800, n20: 100 });
    expect(gain(short, 20)).toBe(8); // a fall is a win for a sell signal
    expect(edge(short, 20)).toBe(9);
    expect(gain(entry({ r5: null }), 5)).toBeNull();
    expect(gain(entry(), "exit")).toBe(25); // the trailing stop let it run past 10%
    expect(edge(entry(), "exit")).toBeNull();
  });

  it("summarises and groups", () => {
    const list = [entry(), entry({ id: 2, score: 45, r20: -300, exit_reason: "STOP", held: 4, strategies: ["a", "b"] }), entry({ id: 3, source: "manual", score: null, r20: null, status: "open", exit_reason: null, held: null })];
    const s = stats(list, 20);
    expect(s).toMatchObject({ count: 3, results: 2, hitRate: 50, exits: { TRAIL: 1, STOP: 1 }, avgHeld: 15, enough: false });
    expect(s.avgGain).toBeCloseTo(3.5);
    expect(list.map(scoreBand)).toEqual(["70+", "40-59", "Own picks"]);
    const byStrategy = groupBy(list, 20, (e) => e.strategies);
    expect(byStrategy.map((g) => [g.key, g.stats.count])).toEqual([
      ["a", 3],
      ["b", 1],
    ]);
  });

  it("names Indian financial-year quarters", () => {
    expect(fyQuarter("2026-04-01")).toBe("FY 2026-27 Q1");
    expect(fyQuarter("2026-09-30")).toBe("FY 2026-27 Q2");
    expect(fyQuarter("2026-11-23")).toBe("FY 2026-27 Q3");
    expect(fyQuarter("2027-02-15")).toBe("FY 2026-27 Q4");
  });
});
