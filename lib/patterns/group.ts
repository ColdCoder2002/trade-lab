/** The candlestick patterns list: one entry per stock with its patterns of the last sessions,
 * filtered by state, side, stock list and pattern, sorted so the most useful come first. */

import type { LiveRow } from "@/lib/patterns/types";
import type { StateFilter } from "@/lib/patterns/view";

export type Side = "all" | "bull" | "bear";
export type Universe = "n500" | "large" | "mid" | "small" | "wl";

export const UNIVERSES: [Universe, string][] = [
  ["n500", "Nifty 500"],
  ["large", "Large cap (Nifty 100)"],
  ["mid", "Mid cap (Midcap 150)"],
  ["small", "Small cap (Smallcap 250)"],
  ["wl", "Watchlist"],
];

export const UNIVERSE_KEY = "tl.patterns.list";

export function readUniverse(raw: string | null | undefined): Universe {
  return UNIVERSES.some(([v]) => v === raw) ? (raw as Universe) : "n500";
}

export type StockGroup = {
  symbol: string;
  name: string;
  rows: LiveRow[]; // the patterns that pass the filters, broke out first, newest first
  mixed: boolean; // bullish and bearish patterns on the same stock
  brokeOut: boolean;
};

const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export function stateBadge(r: LiveRow): string {
  if (r.state === "forming") return "Forming · live candle";
  return r.state === "triggered" ? "Confirmed · broke out" : "Confirmed";
}

export function dateLine(r: LiveRow): string {
  if (r.state === "forming") return `${day(r.day)} · can change until the 3:30 PM close`;
  if (r.state === "triggered") return `Formed ${day(r.formed ?? r.day)} · broke out ${day(r.day)}`;
  return day(r.day);
}

function inUniverse(r: LiveRow, u: Universe): boolean {
  if (u === "n500") return true;
  if (u === "wl") return !!r.watch;
  return r.cap === u;
}

function passes(r: LiveRow, state: StateFilter, side: Side, pattern: string | null): boolean {
  const st = state === "all" || (state === "forming" ? r.state === "forming" : r.state !== "forming");
  return st && (side === "all" || r.side === side) && (!pattern || r.pattern === pattern);
}

const rank = (r: LiveRow) => (r.state === "triggered" ? 0 : 1);

export function groupLive(rows: LiveRow[], state: StateFilter, side: Side, universe: Universe, pattern: string | null = null): StockGroup[] {
  const by = new Map<string, LiveRow[]>();
  for (const r of rows) {
    if (!inUniverse(r, universe)) continue;
    const list = by.get(r.symbol) ?? [];
    list.push(r);
    by.set(r.symbol, list);
  }
  const groups: (StockGroup & { tier: number; strength: number; newest: string })[] = [];
  for (const [symbol, all] of by) {
    const kept = all.filter((r) => passes(r, state, side, pattern)).sort((a, b) => rank(a) - rank(b) || b.day.localeCompare(a.day) || a.pattern_name.localeCompare(b.pattern_name));
    if (!kept.length) continue;
    const bull = all.filter((r) => r.side === "bull").length;
    const bear = all.filter((r) => r.side === "bear").length;
    const mixed = bull > 0 && bear > 0;
    const brokeOut = kept.some((r) => r.state === "triggered");
    const onlyNeutral = bull + bear === 0;
    groups.push({
      symbol,
      name: all[0].name,
      rows: kept,
      mixed,
      brokeOut,
      tier: mixed || onlyNeutral ? 2 : brokeOut ? 0 : 1,
      strength: Math.max(bull, bear),
      newest: kept.reduce((m, r) => (r.day > m ? r.day : m), ""),
    });
  }
  groups.sort((a, b) => a.tier - b.tier || b.strength - a.strength || b.newest.localeCompare(a.newest) || a.symbol.localeCompare(b.symbol));
  return groups.map(({ symbol, name, rows: r, mixed, brokeOut }) => ({ symbol, name, rows: r, mixed, brokeOut }));
}

/** How many stocks show each pattern under the current filters (for the pattern list). */
export function stocksPerPattern(groups: StockGroup[]): Map<string, number> {
  const c = new Map<string, number>();
  for (const g of groups) for (const p of new Set(g.rows.map((r) => r.pattern))) c.set(p, (c.get(p) ?? 0) + 1);
  return c;
}
