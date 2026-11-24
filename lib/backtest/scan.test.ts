import { describe, expect, it } from "vitest";

import {
  applyFilters,
  DEFAULT_FILTERS,
  planBatches,
  reportHref,
  scanHref,
  sectionOf,
  settingsFrom,
  sortRows,
  toResults,
  type ScanResult,
  type ScanSettings,
} from "@/lib/backtest/scan";
import type { ScanResponse, ScanRow, Strategy, Timeframe } from "@/lib/backtest/types";

function strategy(id: string, timeframes: Timeframe[], over: Partial<Strategy> = {}): Strategy {
  const rule = { op: "gt" as const, left: { kind: "price" as const, field: "close" as const }, right: { kind: "value" as const, value: 1 } };
  return { id, name: id.toUpperCase(), description: "", category: "trend", side: "long", timeframes, stop_loss: null, target: null, trailing: null, breakeven: null, entry: rule, exit: rule, ...over };
}

function row(id: string, over: Partial<ScanRow> = {}): ScanRow {
  return {
    strategy_id: id,
    return_pct: "10",
    cagr_pct: "2",
    net_pnl: "1000",
    final_equity: "11000",
    max_drawdown_pct: "12",
    sharpe: 1,
    exposure_pct: "40",
    trades: 10,
    wins: 6,
    losses: 4,
    open_trades: 0,
    win_rate_pct: "60",
    profit_factor: "1.5",
    expectancy: "100",
    avg_win: "300",
    avg_loss: "-200",
    best: "900",
    worst: "-500",
    best_pct: "9",
    worst_pct: "-5",
    charges: "50",
    tax: "100",
    after_tax_return_pct: "9",
    hold: { avg_days: "12", min_days: 1, max_days: 40, avg_bars: "8", min_bars: 1, max_bars: 28 },
    exit_reasons: { SIGNAL: 6, SL: 4 },
    train_return_pct: "8",
    test_return_pct: "2",
    stop_loss: null,
    target: null,
    trailing: null,
    breakeven: null,
    ...over,
  };
}

const SETTINGS: ScanSettings = {
  symbol: "RELIANCE",
  timeframes: ["1D", "15m"],
  period: "5Y",
  start: "",
  end: "",
  capital: "1000000",
  broker: "angel_one",
  slippage: "0.05",
  slab: "30",
};

function results(rows: ScanRow[], timeframe: Timeframe = "1D"): ScanResult[] {
  const resp: ScanResponse = { symbol: "RELIANCE", name: "Reliance", timeframe, product: "CNC", start_t: 0, end_t: 1, bars: 2, buy_hold: null, nifty_pct: null, rows };
  return toResults(resp, [strategy("a", ["1D"]), strategy("b", ["1D"], { category: "momentum" })]);
}

describe("strategy scan", () => {
  it("plans batches per timeframe for strategies that support it", () => {
    const list = Array.from({ length: 23 }, (_, i) => strategy(`s${i}`, i < 20 ? ["1D", "1h"] : ["15m"]));
    const batches = planBatches(list, ["15m", "1D"]);
    expect(batches.map((b) => [b.timeframe, b.ids.length])).toEqual([
      ["1D", 10],
      ["1D", 10],
      ["15m", 3],
    ]);
    expect(planBatches(list, ["1W"])).toEqual([]);
  });

  it("splits swing and intraday", () => {
    expect(sectionOf("1D")).toBe("swing");
    expect(sectionOf("1W")).toBe("swing");
    expect(sectionOf("1h")).toBe("intraday");
    expect(sectionOf("15m")).toBe("intraday");
  });

  it("adds names and keys", () => {
    const [r] = results([row("b")], "1h");
    expect(r.key).toBe("b@1h");
    expect(r.name).toBe("B");
    expect(r.category).toBe("momentum");
  });

  it("filters", () => {
    const rows = results([
      row("a"),
      row("b", { trades: 3 }),
      row("a", { return_pct: "-4", max_drawdown_pct: "30", worst_pct: "-15", win_rate_pct: "30" }),
    ]);
    expect(applyFilters(rows, DEFAULT_FILTERS)).toHaveLength(2); // min 5 trades by default
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, profitableOnly: true })).toHaveLength(1);
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, maxDrawdown: "20" })).toHaveLength(1);
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, maxWorstTrade: "10" })).toHaveLength(1);
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, minWinRate: "50" })).toHaveLength(1);
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, minTrades: "", category: "momentum" })).toHaveLength(1);
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, holdMin: "13" })).toHaveLength(0);
    expect(applyFilters(rows, { ...DEFAULT_FILTERS, timeframe: "15m" })).toHaveLength(0);
  });

  it("sorts by any column; no losses is the best profit factor", () => {
    const rows = results([row("a", { return_pct: "5", profit_factor: null }), row("b", { return_pct: "20" })]);
    expect(sortRows(rows, "return", true).map((r) => r.strategy_id)).toEqual(["b", "a"]);
    expect(sortRows(rows, "return", false).map((r) => r.strategy_id)).toEqual(["a", "b"]);
    expect(sortRows(rows, "profit_factor", true)[0].strategy_id).toBe("a");
    expect(sortRows(rows, "name", false)[0].name).toBe("A");
  });

  it("links to the full report and back to the scan with the same settings", () => {
    const [r] = results([row("a")]);
    const report = new URL(reportHref(r, SETTINGS), "https://x");
    expect(report.pathname).toBe("/backtest");
    expect(Object.fromEntries(report.searchParams)).toMatchObject({ strategy: "a", symbol: "RELIANCE", timeframe: "1D", period: "5Y", capital: "1000000", run: "1" });
    const scan = new URL(scanHref(SETTINGS), "https://x");
    expect(settingsFrom(scan.searchParams, { ...SETTINGS, symbol: "TCS", timeframes: ["1W"] })).toEqual(SETTINGS);
  });
});
