import { describe, expect, it } from "vitest";

import { lastSession, nextMode, sortHoldings, sparkPath, summarize } from "@/lib/paper/portfolio";
import type { Holding } from "@/lib/paper/types";

function h(symbol: string, patch: Partial<Holding> = {}): Holding {
  return { symbol, token: symbol, name: symbol, qty: 1, avg: "100", ltp: "110", prev_close: "105", invested: "100.00", value: "110.00", pnl: "10.00", pnl_pct: "10.00", day_change: "5.00", ...patch };
}

describe("portfolio helpers", () => {
  it("sums holdings to the paisa like the Groww card", () => {
    // Zensar 20 @ 730.76 now 554.50, Bharat Dynamics 8 @ 1145.33 now 1034.80 (screenshot values).
    const s = summarize([
      h("ZENSAR", { invested: "14615.20", value: "11090.00", day_change: "120.00" }),
      h("BDL", { invested: "9162.64", value: "8278.40", day_change: "-40.10" }),
    ]);
    expect(s).toEqual({ count: 2, value: "19368.40", invested: "23777.84", total: "-4409.44", totalPct: "-18.54", day: "79.90", dayPct: "0.41" });
    expect(summarize([]).totalPct).toBe("0.00");
  });

  it("sorts and cycles the value column", () => {
    const rows = [h("B", { value: "50", pnl: "-5", pnl_pct: "-9", day_change: "1" }), h("A", { value: "200", pnl: "20", pnl_pct: "11", day_change: "-3" })];
    expect(sortHoldings(rows, "value").map((x) => x.symbol)).toEqual(["A", "B"]);
    expect(sortHoldings(rows, "day").map((x) => x.symbol)).toEqual(["B", "A"]);
    expect(sortHoldings(rows, "name").map((x) => x.symbol)).toEqual(["A", "B"]);
    expect(nextMode("current")).toBe("returns");
    expect(nextMode("day")).toBe("current");
  });

  it("takes the last session from 15m candles with the previous close as baseline", () => {
    const d1 = Date.UTC(2026, 10, 25, 9, 45) / 1000; // 15:15 IST
    const d2 = Date.UTC(2026, 10, 26, 3, 45) / 1000; // 09:15 IST next day
    const c = (t: number, close: string) => ({ t, o: close, h: close, l: close, c: close, v: 1 });
    expect(lastSession([c(d1, "100"), c(d2, "101"), c(d2 + 900, "103")])).toEqual({ closes: [101, 103], base: 100 });
    expect(lastSession([])).toEqual({ closes: [], base: null });
  });

  it("scales a sparkline into its box", () => {
    expect(sparkPath([1, 3], 2, 100, 20)).toEqual({ points: "0,18 100,2", baseY: 10 });
    expect(sparkPath([1], null, 100, 20).points).toBe("");
  });
});
