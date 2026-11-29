import { describe, expect, it } from "vitest";

import { combine, compare, leader, pickApproach, readApproach } from "@/lib/patterns/approach";
import type { ApproachHit, PatternRun, PatternStat, PatternTrade } from "@/lib/patterns/types";

const trade = (ret: number, outcome: PatternTrade["outcome"] = ret > 0 ? "target" : "stop"): PatternTrade => ({ entry_t: 1, entry: 100, exit_t: 2, exit: 100 + ret, ret, mfe: 0, mae: 0, outcome, stop: 95, target: 110, bars: 3, days: 4 });

const stat = (pattern: string, trades: number, wins: number, avg_ret: number, avg_win: number | null, avg_loss: number | null, open = 0) =>
  ({ pattern, name: pattern, side: "bull", seen: trades + open, trades, wins, losses: trades - wins, open, win_rate: trades ? (wins / trades) * 100 : null, avg_ret, avg_win, avg_loss, best: null, worst: null, avg_bars: null, targets: wins, stops: trades - wins, not_taken: {}, up_after: 0, down_after: 0 }) as PatternStat;

const hit = (t: PatternTrade | null, skipped: ApproachHit["skipped"] = null): ApproachHit => ({ trade: t, skipped });

function run(): PatternRun {
  return {
    symbol: "HAL",
    name: "Hindustan Aeronautics",
    as_of: null,
    years: 5,
    candles: [],
    today: [],
    approaches: [],
    min_target_r: 1.5,
    occurrences: [
      { pattern: "hammer", side: "bull", start_t: 1, end_t: 1, after: 2, checks: { n: 5, ok: [] }, by: { A1: hit(trade(4)), A2: hit(trade(6, "trail")), B1: hit(null, "untriggered"), B2: hit(null, "untriggered") } },
      { pattern: "hammer", side: "bull", start_t: 5, end_t: 5, after: -1, checks: { n: 2, ok: [] }, by: { A1: hit(trade(-3)), A2: hit(trade(-3)), B1: hit(trade(-3)), B2: hit(trade(-3)) } },
    ],
    stats: { A1: [stat("hammer", 2, 1, 0.5, 4, -3)], A2: [stat("hammer", 2, 1, 1.5, 6, -3)], B1: [stat("hammer", 1, 0, -3, null, -3)], B2: [stat("hammer", 1, 0, -3, null, -3)] },
  };
}

describe("pattern approaches", () => {
  it("reads a known approach from the URL, else B1", () => {
    expect(readApproach("A2")).toBe("A2");
    expect(readApproach("Z9")).toBe("B1");
    expect(readApproach(null)).toBe("B1");
  });

  it("shows the run through one approach", () => {
    const a1 = pickApproach(run(), "A1");
    expect(a1.occurrences.map((o) => o.trade?.ret ?? null)).toEqual([4, -3]);
    expect(a1.stats[0].avg_ret).toBe(0.5);
    const b1 = pickApproach(run(), "B1");
    expect(b1.occurrences[0]).toMatchObject({ trade: null, skipped: "untriggered" });
    expect("by" in b1.occurrences[0]).toBe(false);
  });

  it("adds records up weighted by trades", () => {
    // 3 trades at +2 (2 wins of +4, 1 loss of -2) and 1 trade at -1 (a loss)
    const r = combine([stat("a", 3, 2, 2, 4, -2, 1), stat("b", 1, 0, -1, null, -1)]);
    expect(r).toEqual({ trades: 4, wins: 2, open: 1, winRate: 50, avg: 1.25, avgWin: 4, avgLoss: -1.5, profitFactor: 2.67 });
    expect(combine([])).toMatchObject({ trades: 0, winRate: null, avg: null, profitFactor: null });
  });

  it("compares the 4 approaches, also with a confirmations minimum", () => {
    const all = compare(run(), null, 0);
    expect(all.A2.avg).toBe(1.5);
    expect(all.B1.trades).toBe(1);
    // only the first appearance has 3+ confirmations: A2 keeps its +6 trailing trade, B1 none
    const strong = compare(run(), "hammer", 3);
    expect(strong.A2).toMatchObject({ trades: 1, avg: 6, winRate: 100 });
    expect(strong.B1.trades).toBe(0);
  });

  it("names a leader only with enough trades", () => {
    const rec = compare(run(), null, 0);
    expect(leader(rec)).toBeNull(); // 2 trades at most: too few
    const many = { ...rec, A1: { ...rec.A1, trades: 9, avg: 1 }, B2: { ...rec.B2, trades: 12, avg: 2.2 } };
    expect(leader(many)).toBe("B2");
  });
});
