/** Strategy scan: batches to send, rows to rank and filter, links, and the last scan in the browser. */

import { unusedSuggestions } from "@/lib/backtest/report";
import type { Category, Period, ScanBuyHold, ScanResponse, ScanRow, Strategy, Timeframe } from "@/lib/backtest/types";

export const BATCH_SIZE = 10;
export const SCAN_TIMEFRAMES: Timeframe[] = ["1D", "1W", "1h", "15m"];

export type ScanSettings = {
  symbol: string;
  timeframes: Timeframe[];
  period: Period;
  start: string;
  end: string;
  capital: string;
  broker: string;
  slippage: string;
  slab: string;
};

export type Batch = { timeframe: Timeframe; ids: string[] };

/** Every strategy on every chosen timeframe it supports, in groups of `size`. */
export function planBatches(strategies: Strategy[], timeframes: Timeframe[], size = BATCH_SIZE): Batch[] {
  const out: Batch[] = [];
  for (const tf of SCAN_TIMEFRAMES.filter((t) => timeframes.includes(t))) {
    const ids = strategies.filter((s) => s.timeframes.includes(tf)).map((s) => s.id);
    for (let i = 0; i < ids.length; i += size) out.push({ timeframe: tf, ids: ids.slice(i, i + size) });
  }
  return out;
}

export type Section = "swing" | "intraday";
export const sectionOf = (tf: Timeframe): Section => (tf === "1h" || tf === "15m" ? "intraday" : "swing");

export type ScanResult = ScanRow & {
  key: string;
  timeframe: Timeframe;
  name: string;
  category: Category;
  side: Strategy["side"];
  suggests: string | null; // the strategy's own stop / target / trailing, not used in the scan
};
export type Bench = { timeframe: Timeframe; buyHold: ScanBuyHold | null; niftyPct: string | null; start_t: number; end_t: number; bars: number };

export function toResults(resp: ScanResponse, strategies: Strategy[]): ScanResult[] {
  const byId = new Map(strategies.map((s) => [s.id, s]));
  return resp.rows.map((r) => {
    const s = byId.get(r.strategy_id);
    return {
      ...r,
      key: `${r.strategy_id}@${resp.timeframe}`,
      timeframe: resp.timeframe,
      name: s?.name ?? r.strategy_id,
      category: s?.category ?? "custom",
      side: s?.side ?? "long",
      suggests: s ? unusedSuggestions({ strategy: s, settings: r }) : null,
    };
  });
}

export function benchOf(resp: ScanResponse): Bench {
  const { timeframe, buy_hold, nifty_pct, start_t, end_t, bars } = resp;
  return { timeframe, buyHold: buy_hold, niftyPct: nifty_pct, start_t, end_t, bars };
}

export type Filters = {
  minTrades: string;
  minWinRate: string;
  maxDrawdown: string;
  minBestTrade: string; // best single trade at least +x%
  maxWorstTrade: string; // worst single trade no worse than -x%
  holdMin: string; // average holding, days
  holdMax: string;
  category: Category | "all";
  timeframe: Timeframe | "all";
  profitableOnly: boolean;
  beatsBuyHold: boolean; // swing rows only; rows without a buy & hold (intraday) are kept
  heldUp: boolean; // profit in both train (first 70%) and test (last 30%)
};

export const DEFAULT_FILTERS: Filters = {
  minTrades: "5",
  minWinRate: "",
  maxDrawdown: "",
  minBestTrade: "",
  maxWorstTrade: "",
  holdMin: "",
  holdMax: "",
  category: "all",
  timeframe: "all",
  profitableOnly: false,
  beatsBuyHold: false,
  heldUp: false,
};

/** How many filters differ from the defaults (for the "Filters (3)" badge). */
export function activeFilters(f: Filters): number {
  return (Object.keys(DEFAULT_FILTERS) as (keyof Filters)[]).filter((k) => f[k] !== DEFAULT_FILTERS[k]).length;
}

/** Buy & hold return per timeframe, for the "beats buy & hold" filter and markers. */
export function buyHoldBy(benches: Bench[]): Partial<Record<Timeframe, number>> {
  const out: Partial<Record<Timeframe, number>> = {};
  for (const b of benches) if (b.buyHold) out[b.timeframe] = Number(b.buyHold.return_pct);
  return out;
}

export const isHeldUp = (r: ScanResult) => Number(r.train_return_pct ?? -1) > 0 && Number(r.test_return_pct ?? -1) > 0;

const num = (s: string): number | null => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null);

export function applyFilters(rows: ScanResult[], f: Filters, buyHold: Partial<Record<Timeframe, number>> = {}): ScanResult[] {
  const minTrades = num(f.minTrades);
  const minWin = num(f.minWinRate);
  const maxDd = num(f.maxDrawdown);
  const minBest = num(f.minBestTrade);
  const maxWorst = num(f.maxWorstTrade);
  const holdMin = num(f.holdMin);
  const holdMax = num(f.holdMax);
  return rows.filter(
    (r) =>
      (minTrades === null || r.trades >= minTrades) &&
      (minWin === null || Number(r.win_rate_pct) >= minWin) &&
      (maxDd === null || Number(r.max_drawdown_pct) <= maxDd) &&
      (minBest === null || Number(r.best_pct) >= minBest) &&
      (maxWorst === null || Number(r.worst_pct) >= -Math.abs(maxWorst)) &&
      (holdMin === null || Number(r.hold.avg_days) >= holdMin) &&
      (holdMax === null || Number(r.hold.avg_days) <= holdMax) &&
      (f.category === "all" || r.category === f.category) &&
      (f.timeframe === "all" || r.timeframe === f.timeframe) &&
      (!f.profitableOnly || Number(r.return_pct) > 0) &&
      (!f.beatsBuyHold || buyHold[r.timeframe] === undefined || Number(r.return_pct) > buyHold[r.timeframe]!) &&
      (!f.heldUp || isHeldUp(r)),
  );
}

export type SortKey = "return" | "cagr" | "trades" | "win_rate" | "max_dd" | "profit_factor" | "after_tax" | "train" | "test" | "name";

function sortValue(r: ScanResult, key: SortKey): number {
  switch (key) {
    case "return":
      return Number(r.return_pct);
    case "cagr":
      return Number(r.cagr_pct);
    case "trades":
      return r.trades;
    case "win_rate":
      return Number(r.win_rate_pct);
    case "max_dd":
      return Number(r.max_drawdown_pct);
    case "profit_factor":
      // no losing trades: best possible, unless there were no trades at all
      return r.profit_factor === null ? (r.wins > 0 ? Infinity : -Infinity) : Number(r.profit_factor);
    case "after_tax":
      return Number(r.after_tax_return_pct);
    case "train":
      return r.train_return_pct === null ? -Infinity : Number(r.train_return_pct);
    case "test":
      return r.test_return_pct === null ? -Infinity : Number(r.test_return_pct);
    case "name":
      return 0;
  }
}

export function sortRows(rows: ScanResult[], key: SortKey, desc: boolean): ScanResult[] {
  const sign = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (key === "name") return sign * a.name.localeCompare(b.name);
    const d = sortValue(a, key) - sortValue(b, key);
    return (Number.isNaN(d) ? 0 : sign * d) || a.name.localeCompare(b.name);
  });
}

function common(s: ScanSettings): URLSearchParams {
  const p = new URLSearchParams({ symbol: s.symbol, period: s.period, capital: s.capital, broker: s.broker, slippage: s.slippage, slab: s.slab });
  if (s.period === "custom") {
    if (s.start) p.set("start", s.start);
    if (s.end) p.set("end", s.end);
  }
  return p;
}

/** Full /backtest report for one row, with the same settings (opens and runs at once). */
export function reportHref(r: ScanResult, s: ScanSettings): string {
  const p = common(s);
  p.set("strategy", r.strategy_id);
  p.set("timeframe", r.timeframe);
  p.set("train", "1");
  p.set("run", "1");
  return `/backtest?${p.toString()}`;
}

export function scanHref(s: ScanSettings, run = true): string {
  const p = common(s);
  p.set("timeframes", s.timeframes.join(","));
  if (run) p.set("run", "1");
  return `/backtest/scan?${p.toString()}`;
}

export function settingsFrom(params: URLSearchParams, fallback: ScanSettings): ScanSettings {
  const get = (k: string) => params.get(k) ?? undefined;
  const periods: Period[] = ["1Y", "3Y", "5Y", "10Y", "15Y", "max", "custom"];
  const period = periods.find((p) => p === params.get("period")) ?? fallback.period;
  const tfs = (params.get("timeframes") ?? "").split(",").filter((t): t is Timeframe => SCAN_TIMEFRAMES.includes(t as Timeframe));
  return {
    symbol: (get("symbol") ?? fallback.symbol).toUpperCase(),
    timeframes: tfs.length ? tfs : fallback.timeframes,
    period,
    start: get("start") ?? fallback.start,
    end: get("end") ?? fallback.end,
    capital: get("capital") ?? fallback.capital,
    broker: get("broker") ?? fallback.broker,
    slippage: get("slippage") ?? fallback.slippage,
    slab: get("slab") ?? fallback.slab,
  };
}

const YEARS: Partial<Record<Period, number>> = { "1Y": 1, "3Y": 3, "5Y": 5, "10Y": 10, "15Y": 15 };
const YEAR_S = 365.25 * 86400;

export type Coverage = { years: number; wanted: number | null; short: boolean };

/** How many years a timeframe's data covers, and whether that is less than the chosen period. */
export function coverage(b: Bench, period: Period, now = Date.now() / 1000): Coverage {
  const years = (b.end_t - b.start_t) / YEAR_S;
  const wanted = YEARS[period] ?? null;
  const short = wanted !== null && b.start_t - (now - wanted * YEAR_S) > 45 * 86400;
  return { years, wanted, short };
}

export type SavedScan = { settings: ScanSettings; results: ScanResult[]; benches: Bench[]; failed: { timeframe: Timeframe; message: string }[]; at: number };

const SCAN_KEY = "trade-lab:last-scan";

export function sameSettings(a: ScanSettings, b: ScanSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function saveScan(s: SavedScan): void {
  try {
    localStorage.setItem(SCAN_KEY, JSON.stringify(s));
  } catch {
    // storage blocked or full: the scan still shows until the tab closes
  }
}

export function loadScan(): SavedScan | null {
  try {
    const raw = localStorage.getItem(SCAN_KEY);
    return raw ? (JSON.parse(raw) as SavedScan) : null;
  } catch {
    return null;
  }
}
