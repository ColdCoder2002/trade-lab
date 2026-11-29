import { describe, expect, it } from "vitest";

import { activeFilters, checkGroups, confirmView, NO_FILTER, passesConfirm, restat, tone, verdict, word } from "@/lib/patterns/confirm";
import type { Checks, Occurrence, PatternResult, PatternStat } from "@/lib/patterns/types";

const BELT: Checks = { n: 4, ok: [true, true, true, true, false, false, false], volume: 2.1, delivery: 1.7, delivery_pct: 54.2, candle: 1.3, close: 54, dma: 44.6, level: 49.14, level_away: 9, rsi: 61, market: -1.6 };

describe("checks panel", () => {
  it("groups the rows with values and limits", () => {
    const g = checkGroups(BELT, "bull");
    expect(g.map((x) => x.title)).toEqual(["Strength", "Location", "Market"]);
    expect(g[0].rows).toEqual([
      { name: "Volume", ok: true, value: "2.1× avg", need: "1.5×" },
      { name: "Delivery", ok: true, value: "1.7× avg · 54%", need: "1.5×" },
      { name: "Candle size", ok: true, value: "1.3× avg", need: "1×" },
    ]);
    expect(g[1].rows.map((r) => r.value)).toEqual(["above 200 DMA", "₹49.14 · 9.0% away", "61"]);
    expect(g[1].rows[2].need).toBe("≤40");
    expect(g[2].rows[0]).toEqual({ name: "Nifty 50", ok: false, value: "−1.6% in 20d", need: "up" });
  });

  it("flips names and limits for bearish patterns and says no data", () => {
    const g = checkGroups({ n: 0, ok: [null, null, null, null, null, null, null] }, "bear");
    expect(g[1].rows[1]).toEqual({ name: "Resistance", ok: null, value: "no data", need: "≤3%" });
    expect(g[1].rows[2].need).toBe("≥60");
    expect(g[0].rows[1].value).toBe("no data");
  });

  it("sums it up in one line", () => {
    expect(verdict(BELT, "bull")).toBe("High volume and delivery, uptrend; but far from support, not oversold, market falling.");
    expect(verdict({ n: 0, ok: [null, null, null, null, null, null, null] }, "bull")).toBe("Not enough data yet.");
    expect([tone(5), tone(4), tone(2), word(6), word(3), word(1)]).toEqual(["hi", "mid", "lo", "Strong", "Fair", "Weak"]);
  });
});

describe("list filters", () => {
  it("passes only patterns that meet every filter that is on", () => {
    expect(passesConfirm(null, NO_FILTER)).toBe(true);
    expect(passesConfirm(null, { ...NO_FILTER, min: 3 })).toBe(false); // forming: not checked yet
    expect(passesConfirm(BELT, { ...NO_FILTER, min: 4, volume: 2, delivery: 1.5, trend: true })).toBe(true);
    expect(passesConfirm(BELT, { ...NO_FILTER, min: 5 })).toBe(false);
    expect(passesConfirm(BELT, { ...NO_FILTER, volume: 3 })).toBe(false);
    expect(passesConfirm(BELT, { ...NO_FILTER, level: true })).toBe(false);
    expect(activeFilters({ min: 4, volume: 0, delivery: 2, trend: true, level: false, top: false })).toBe(3);
  });
});

describe("Pattern Lab with min confirmations", () => {
  const trade = (ret: number, outcome: "target" | "stop" | "open") => ({ entry_t: 1, entry: 100, exit_t: 2, exit: 100 + ret, ret, mfe: 0, mae: 0, outcome, stop: 92, target: 110, bars: 4, days: 5 });
  const occ = (n: number, t: ReturnType<typeof trade> | null, after: number): Occurrence => ({ pattern: "hammer", side: "bull", start_t: 1, end_t: n, after, trade: t, skipped: t ? null : "too_close", checks: { n, ok: [] } });
  const all = [occ(5, trade(10, "target"), 3), occ(4, trade(-8, "stop"), -2), occ(2, trade(-8, "stop"), -1), occ(6, null, 1), occ(5, trade(2, "open"), 1)];
  const stat = { pattern: "hammer", name: "Hammer", side: "bull", seen: 5, trades: 3, wins: 1, losses: 2, win_rate: 33.3 } as PatternStat;

  it("recomputes the win rate from the appearances that pass", () => {
    const s = restat(stat, all, 4);
    expect([s.seen, s.trades, s.wins, s.losses, s.open, s.win_rate]).toEqual([4, 2, 1, 1, 1, 50]);
    expect([s.avg_ret, s.avg_win, s.avg_loss, s.best, s.worst]).toEqual([1, 10, -8, 10, -8]);
    expect([s.targets, s.stops, s.not_taken.too_close, s.up_after, s.down_after]).toEqual([1, 1, 1, 3, 1]);
    expect(restat(stat, all, 7).win_rate).toBeNull();
  });

  it("filters the appearances and drops patterns with none left", () => {
    const r = { occurrences: all, stats: [stat, { ...stat, pattern: "doji" }] } as unknown as PatternResult;
    expect(confirmView(r, 0)).toBe(r);
    const v = confirmView(r, 5);
    expect(v.occurrences).toHaveLength(3);
    expect(v.stats.map((s) => s.pattern)).toEqual(["hammer"]);
  });
});
