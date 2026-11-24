import { describe, expect, it } from "vitest";

import { affordability, capitalPerStock, combineEqual, curveStats, periodStart, replayShared, stockStats, weekKey } from "@/lib/backtest/multi";
import type { MultiStock, MultiTrade, ScanRow } from "@/lib/backtest/types";

const DAY = 86400;
const T0 = 1767225600; // 2026-01-01 00:00 UTC (Thursday)

function trade(entryDay: number, exitDay: number, pct: number): MultiTrade {
  return { entry_t: T0 + entryDay * DAY, exit_t: T0 + exitDay * DAY, entry_price: "100", exit_price: "100", net_pnl: "0", pnl_pct: String(pct), exit_reason: "SIGNAL", is_open: false };
}

function stock(symbol: string, equity: [number, number][], trades: MultiTrade[] = [], row: Partial<ScanRow> = {}, bh: string | null = "10"): MultiStock {
  return {
    symbol,
    name: symbol,
    industry: "",
    row: { return_pct: "0", trades: trades.length, wins: 0, ...row } as ScanRow,
    buy_hold_pct: bh,
    start_t: equity[0]?.[0] ?? T0,
    end_t: equity[equity.length - 1]?.[0] ?? T0,
    price_min: "1",
    price_max: "1",
    splits: [],
    equity,
    trades,
  };
}

describe("multi-stock portfolio", () => {
  it("averages equal-capital lines week by week, cash before a stock starts", () => {
    const a = stock("A", [
      [T0, 1],
      [T0 + 7 * DAY, 1.2],
      [T0 + 14 * DAY, 1.4],
    ]);
    const b = stock("B", [
      [T0 + 7 * DAY + 3600, 1], // same week as A's second point
      [T0 + 14 * DAY, 0.8],
    ]);
    const curve = combineEqual([a, b]);
    expect(curve.map((p) => p.v)).toEqual([1, 1.1, 1.1]);
    expect(weekKey(T0)).not.toBe(weekKey(T0 + 7 * DAY));
  });

  it("replays shared capital with a slot limit", () => {
    const a = stock("A", [[T0, 1]], [trade(0, 10, 10), trade(20, 30, -5)]);
    const b = stock("B", [[T0, 1]], [trade(0, 5, 20), trade(6, 8, 10)]);
    const c = stock("C", [[T0, 1]], [trade(1, 4, 50)]); // both slots busy: missed
    const r = replayShared([a, b, c], 2);
    expect(r.missed).toBe(1);
    expect(r.taken.map((t) => t.symbol)).toEqual(["A", "B", "B", "A"]);
    // A 0.5 and B 0.5; B closes at 0.6 and the next B trade takes it (-> 0.66); A closes at 0.55;
    // the last A trade gets half of 1.21 and loses 5%: 0.605 + 0.605 * 0.95
    expect(r.curve[r.curve.length - 1].v).toBeCloseTo(1.17975, 6);
    expect(r.curve.map((p) => p.t)).toEqual([...r.curve.map((p) => p.t)].sort((x, y) => x - y));
  });

  it("measures a curve and the stocks", () => {
    const s = curveStats([
      { t: T0, v: 1 },
      { t: T0 + 182 * DAY, v: 1.5 },
      { t: T0 + 365.25 * DAY, v: 1.2 },
    ]);
    expect(s.returnPct).toBeCloseTo(20);
    expect(s.cagrPct).toBeCloseTo(20);
    expect(s.maxDrawdownPct).toBeCloseTo(20);
    const st = stockStats([stock("A", [[T0, 1]], [], { return_pct: "30", wins: 2, trades: 3 }), stock("B", [[T0, 1]], [], { return_pct: "-5", trades: 1 }, null), stock("C", [[T0, 1]], [], { return_pct: "5" })]);
    expect(st).toMatchObject({ profitable: 2, beatBuyHold: 1, withBuyHold: 2, medianReturn: 5, trades: 4, wins: 2 });
    expect(capitalPerStock(1000000, "equal", 50, 10)).toBe(20000);
    expect(capitalPerStock(1000000, "shared", 50, 10)).toBe(100000);
  });

  it("flags stocks the capital cannot buy and suggests enough", () => {
    const mk = (symbol: string, lo: string, hi: string) => ({ ...stock(symbol, [[T0, 1]]), price_min: lo, price_max: hi, splits: [] });
    const list = [mk("CHEAP", "100", "400"), mk("MID", "1500", "2600"), mk("DEAR", "9000", "14000")];
    const a = affordability(list, 2000, "equal", 10);
    expect(a.never).toEqual(["DEAR"]);
    expect(a.partly).toEqual(["MID"]);
    expect(a.suggested).toBe(50000); // 14,000 x 1.02 x 3 stocks = 42,840, rounded up to ₹10,000
    expect(affordability(list, 2000, "shared", 5).suggested).toBe(80000); // x 5 slots = 71,400
    expect(periodStart("5Y", new Date("2026-11-24T00:00:00Z"))).toBe("2021-11-24");
    expect(periodStart("max")).toBeNull();
  });
});
