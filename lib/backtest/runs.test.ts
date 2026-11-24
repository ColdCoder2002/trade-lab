import { describe, expect, it } from "vitest";

import { filterRuns, runTags, sortRuns } from "@/lib/backtest/runs";
import type { RunItem } from "@/lib/backtest/types";

function run(id: number, over: Partial<RunItem> & { ret?: string; dd?: string } = {}): RunItem {
  const { ret = "10", dd = "20", ...rest } = over;
  return {
    id,
    symbol: "RELIANCE",
    strategy_id: "rsi-30-70",
    strategy_name: "RSI 30/70 reversal",
    timeframe: "1D",
    period: "5Y",
    saved: true,
    name: "",
    notes: "",
    tags: [],
    summary: { return_pct: ret, cagr_pct: ret, max_drawdown_pct: dd, trades: 5, win_rate_pct: "60", net_pnl: "1", after_tax_return_pct: ret, buy_hold_pct: null, start_t: 0, end_t: 1, capital: "100000" },
    created_at: "2026-11-01T00:00:00Z",
    used_at: `2026-11-0${id}T00:00:00Z`,
    expires_at: null,
    ...rest,
  };
}

describe("saved runs list", () => {
  const list = [run(1, { tags: ["swing"], ret: "30", dd: "40" }), run(2, { symbol: "TCS", notes: "Tight stop", tags: ["swing", "it"], ret: "5", dd: "10" }), run(3, { name: "Golden", ret: "-2" })];

  it("collects tags and filters by text and tag", () => {
    expect(runTags(list)).toEqual(["it", "swing"]);
    expect(filterRuns(list, "tcs", null).map((r) => r.id)).toEqual([2]);
    expect(filterRuns(list, "tight", null).map((r) => r.id)).toEqual([2]);
    expect(filterRuns(list, "golden", null).map((r) => r.id)).toEqual([3]);
    expect(filterRuns(list, "", "swing").map((r) => r.id)).toEqual([1, 2]);
  });

  it("sorts", () => {
    expect(sortRuns(list, "recent").map((r) => r.id)).toEqual([3, 2, 1]);
    expect(sortRuns(list, "return").map((r) => r.id)).toEqual([1, 2, 3]);
    expect(sortRuns(list, "drawdown")[0].id).toBe(2);
  });
});
