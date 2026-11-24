import { describe, expect, it } from "vitest";

import { csvFileName, istStamp, tradesCsv } from "@/lib/backtest/csv";
import type { BacktestResult, BacktestTrade } from "@/lib/backtest/types";

const trade = {
  side: "long",
  entry_t: 1767411900, // 2026-01-03 09:15 IST
  entry_price: "1010.00",
  exit_t: 1769139900,
  exit_price: "1040.00",
  qty: 10,
  exit_reason: "TARGET",
  days_held: 20,
  gross_pnl: "300.00",
  charges: "40.50",
  net_pnl: "259.50",
  pnl_pct: "2.57",
  is_open: false,
} as BacktestTrade;

describe("trades CSV", () => {
  it("writes IST times and one row per trade", () => {
    expect(istStamp(1767411900)).toBe("2026-01-03 09:15");
    const r = { symbol: "M&M", timeframe: "1D", strategy: { id: "rsi-30-70" }, trades: [trade, { ...trade, side: "short, odd" }] } as unknown as BacktestResult;
    const lines = tradesCsv(r).trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0].startsWith("#,Side,Entry (IST)")).toBe(true);
    expect(lines[1]).toBe("1,long,2026-01-03 09:15,1010.00,2026-01-23 09:15,1040.00,10,TARGET,20,300.00,40.50,259.50,2.57,no");
    expect(lines[2]).toContain('"short, odd"');
    expect(csvFileName(r)).toBe("M_M-rsi-30-70-1D-trades.csv");
  });
});
