import { describe, expect, it } from "vitest";

import { miniPlan } from "@/lib/patterns/mini";
import type { LiveRow, MiniBar } from "@/lib/patterns/types";

const bar = (t: string): MiniBar => ({ t, o: 10, h: 11, low: 9, c: 10.5 });
const BARS = ["2026-11-21", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"].map(bar);
const row = (pattern: string, formed: string, state: LiveRow["state"] = "confirmed"): LiveRow => ({ symbol: "X", name: "X", industry: "", pattern, pattern_name: pattern, side: "bull", state, day: formed, formed });
const size = (p: string) => (p === "three_inside_up" ? 3 : p === "hammer" ? 1 : 2);

describe("mini chart", () => {
  it("marks each pattern's candles up to the day it formed", () => {
    const p = miniPlan(BARS, [row("harami", "2026-11-26"), row("three_inside_up", "2026-11-27")], size);
    expect([...p.marked].sort()).toEqual([2, 3, 4]);
    expect(p.today).toBe(false);
  });

  it("adds a today slot for a pattern on the open candle", () => {
    const p = miniPlan(BARS, [row("engulfing", "2026-11-28", "forming")], size);
    expect(p.today).toBe(true);
    expect([...p.marked].sort()).toEqual([4, 5]);
  });

  it("skips a day it does not have", () => {
    expect(miniPlan(BARS, [row("hammer", "2026-11-01")], size).marked.size).toBe(0);
    expect(miniPlan([], [row("hammer", "2026-11-27")], size).today).toBe(true);
  });
});
