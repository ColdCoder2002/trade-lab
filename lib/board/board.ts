/** Signal Board list: filters, score bands and plain-language labels. */

import type { BoardHit, BoardRow } from "@/lib/board/types";

export const FAMILIES = ["trend", "momentum", "mean_reversion", "breakout", "volume"] as const;
export const FAMILY_LABEL: Record<string, string> = {
  trend: "Trend",
  momentum: "Momentum",
  mean_reversion: "Mean reversion",
  breakout: "Breakout",
  volume: "Volume",
};

export type BoardFilters = { minScore: number; index: string; industry: string; family: string; text: string };
export const DEFAULT_BOARD_FILTERS: BoardFilters = { minScore: 0, index: "all", industry: "all", family: "all", text: "" };

export function filterBoard(rows: BoardRow[], f: BoardFilters): BoardRow[] {
  const q = f.text.trim().toUpperCase();
  return rows.filter(
    (r) =>
      r.score >= f.minScore &&
      (f.index === "all" || r.indices.includes(f.index)) &&
      (f.industry === "all" || r.industry === f.industry) &&
      (f.family === "all" || r.families.includes(f.family)) &&
      (!q || r.symbol.includes(q) || r.name.toUpperCase().includes(q)),
  );
}

export function industries(rows: BoardRow[]): string[] {
  return [...new Set(rows.map((r) => r.industry).filter(Boolean))].sort();
}

export type Band = "strong" | "medium" | "weak";
export const band = (score: number): Band => (score >= 70 ? "strong" : score >= 40 ? "medium" : "weak");

export function ageLabel(age: number): string {
  return age === 0 ? "today" : age === 1 ? "1 day ago" : `${age} days ago`;
}

/** "12 trades · 67% wins · PF 1.8 · +45% (buy & hold +30%)" or why there is no record. */
export function provenLabel(h: BoardHit): string {
  const p = h.proven;
  if (!p) return "no record on this stock yet";
  if (p.trades === 0) return "never traded on this stock";
  const pf = p.profit_factor === null ? "no losses" : `PF ${p.profit_factor.toFixed(1)}`;
  const ret = `${p.return_pct >= 0 ? "+" : ""}${p.return_pct.toFixed(0)}%`;
  const bh = p.buy_hold_pct === null ? "" : ` (buy & hold ${p.buy_hold_pct >= 0 ? "+" : ""}${p.buy_hold_pct.toFixed(0)}%)`;
  return `${p.trades} trade${p.trades === 1 ? "" : "s"} · ${p.win_rate_pct.toFixed(0)}% wins · ${pf} · ${ret}${bh}`;
}

/** Score from which a buy signal is "Triggered" and gets a one-click paper buy. */
export const TRIGGER_SCORE = 70;

/** Paper buy size: risk 1% of the account on the stop, but never more than 10% of it in one stock. */
export function signalQty(equity: number, close: number, slPct: number): number {
  if (!(equity > 0) || !(close > 0)) return 0;
  const risk = slPct > 0 ? (equity * 0.01) / (slPct / 100) : Infinity;
  return Math.max(1, Math.floor(Math.min(equity * 0.1, risk) / close));
}
