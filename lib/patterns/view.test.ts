import { describe, expect, it } from "vitest";

import type { Occurrence, PatternInfo, PatternStat } from "@/lib/patterns/types";
import { filterLive, histogram, initials, markers, ranked, ringDash, shapeBoxes } from "@/lib/patterns/view";

describe("pattern lab helpers", () => {
  it("lays out textbook candles with the high at the top", () => {
    const [a, b] = shapeBoxes(
      [
        [55, 58, 38, 40],
        [36, 72, 34, 70],
      ],
      100,
      100,
      0,
    );
    expect(a.up).toBe(false);
    expect(b.up).toBe(true);
    expect(b.wickTop).toBe(0); // 72 is the highest high
    expect(b.wickBottom).toBe(100); // 34 is the lowest low
    expect(a.x).toBeLessThan(b.x);
  });

  it("bins returns with zero as an edge", () => {
    const h = histogram([-3, -1, 0.5, 2, 2.5, 6], 4);
    expect(h.reduce((s, b) => s + b.n, 0)).toBe(6);
    expect(h.some((b) => b.from === 0 || b.to === 0)).toBe(true);
    expect(histogram([])).toEqual([]);
  });

  it("ranks by win rate with enough closed trades", () => {
    const s = (pattern: string, trades: number, win_rate: number | null) => ({ pattern, trades, win_rate }) as PatternStat;
    expect(ranked([s("a", 2, 90), s("b", 10, 40), s("c", 8, 60), s("d", 9, null)]).map((x) => x.pattern)).toEqual(["c", "b"]);
  });

  it("builds chart markers by side, optionally for one pattern", () => {
    const info = new Map<string, PatternInfo>([
      ["hammer", { id: "hammer", name: "Hammer" } as PatternInfo],
      ["bearish_engulfing", { id: "bearish_engulfing", name: "Bearish Engulfing" } as PatternInfo],
    ]);
    const occ = [
      { pattern: "bearish_engulfing", side: "bear", start_t: 1, end_t: 20, after: null, trade: null, skipped: null },
      { pattern: "hammer", side: "bull", start_t: 5, end_t: 10, after: null, trade: null, skipped: null },
    ] as Occurrence[];
    const m = markers(occ, info, (t) => t + 1, null);
    expect(m.map((x) => [x.time, x.shape, x.text])).toEqual([
      [11, "arrowUp", "H"],
      [21, "arrowDown", "BE"],
    ]);
    expect(markers(occ, info, (t) => t, "hammer")).toHaveLength(1);
    expect(initials("Three White Soldiers")).toBe("TWS");
    expect(ringDash(50, 10)).toBe("31.42 31.42");
  });
});

describe("live pattern filters", () => {
  const rows = [
    { state: "forming", side: "bull", pattern: "hammer" },
    { state: "formed", side: "bear", pattern: "shooting_star" },
    { state: "confirmed", side: "bull", pattern: "doji" },
    { state: "triggered", side: "bull", pattern: "hammer" },
  ];
  it("groups finished candles under confirmed and filters side and pattern", () => {
    expect(filterLive(rows, "forming", "all")).toHaveLength(1);
    expect(filterLive(rows, "confirmed", "all")).toHaveLength(3);
    expect(filterLive(rows, "all", "bear")).toHaveLength(1);
    expect(filterLive(rows, "all", "all", "hammer")).toHaveLength(2);
    expect(filterLive(rows, "confirmed", "bull", "hammer")).toHaveLength(1);
  });
});
