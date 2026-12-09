/** The candlestick patterns list: one entry per stock with its patterns of the last sessions,
 * filtered by state, side, stock list and pattern, sorted so the most useful come first. */

import { NO_FILTER, passesConfirm, type ConfirmFilter } from "@/lib/patterns/confirm";
import type { LiveRow, PatternSide } from "@/lib/patterns/types";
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

export type Period = "all" | "today" | "weekly";

export const PERIODS: [Period, string][] = [
  ["all", "All"],
  ["today", "Today"],
  ["weekly", "Weekly"],
];

export function readPeriod(raw: string | null | undefined): Period {
  return PERIODS.some(([v]) => v === raw) ? (raw as Period) : "all";
}

const weekly = (r: LiveRow) => r.tf === "1w";

/** "all": daily-candle patterns of the last sessions; "today": those that formed on the newest
 * session (`latest`; a breakout counts by the day its pattern formed); "weekly": patterns on
 * weekly candles. */
export function inPeriod(rows: LiveRow[], period: Period, latest: string | undefined): LiveRow[] {
  if (period === "weekly") return rows.filter(weekly);
  const daily = rows.filter((r) => !weekly(r));
  return period === "today" && latest ? daily.filter((r) => (r.formed ?? r.day) === latest) : daily;
}

export type StockGroup = {
  symbol: string;
  name: string;
  rows: LiveRow[]; // the patterns that pass the filters, broke out first, newest first
  mixed: boolean; // bullish and bearish patterns on the same stock
  brokeOut: boolean;
  lean: { side: PatternSide | "mixed"; n: number }; // the corner badge: "Bullish ×3", "Mixed"
};

const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export type StatusKind = "forming" | "confirmed" | "broke";

/** The short status next to a pattern: an icon and its dates; `tip` explains it (hover / tap). */
export function rowStatus(r: LiveRow): { kind: StatusKind; text: string; tip: string } {
  const up = r.side !== "bear";
  if (weekly(r)) return weekStatus(r, up);
  if (r.state === "forming")
    return { kind: "forming", text: `◔ ${day(r.day)} · live`, tip: `Today's candle is still open, so this uses the live price. The pattern can change or disappear until the 3:30 PM close.` };
  if (r.state === "triggered") {
    const f = day(r.formed ?? r.day);
    const b = day(r.day);
    const from = f.split(" ")[1] === b.split(" ")[1] ? f.split(" ")[0] : f;
    return {
      kind: "broke",
      text: `↗ ${from} → ${b}`,
      tip: `Formed on ${f}. On ${b} the price closed ${up ? "above the pattern's high" : "below the pattern's low"}, so the expected ${up ? "rise" : "fall"} has started. Stronger than Confirmed, but the entry may be a little late.`,
    };
  }
  return {
    kind: "confirmed",
    text: `✓ ${day(r.day)}`,
    tip: `The pattern's last candle closed on ${day(r.day)}, so the pattern is complete. The price has not ${up ? "gone above its high" : "gone below its low"} yet; wait for that before entering.`,
  };
}

/** A weekly-candle pattern: dates are the weeks' first sessions. */
function weekStatus(r: LiveRow, up: boolean): { kind: StatusKind; text: string; tip: string } {
  const f = day(r.formed ?? r.day);
  if (r.state === "triggered") {
    const b = day(r.day);
    return {
      kind: "broke",
      text: `↗ Wk ${f} → ${b}`,
      tip: `Formed on the weekly candle of the week of ${f}. The next week (from ${b}) closed ${up ? "above the pattern's high" : "below the pattern's low"}, so the expected ${up ? "rise" : "fall"} has started.`,
    };
  }
  return {
    kind: "confirmed",
    text: `✓ Wk ${f}`,
    tip: `Formed on the weekly candle of the week of ${f} (one candle per week). Wait for a weekly close ${up ? "above its high" : "below its low"} before entering.`,
  };
}

export const STATUS_KEY: [StatusKind, string, string][] = [
  ["confirmed", "✓ Confirmed", "The pattern's last candle has closed, so the pattern is complete. The price has not yet moved past its high (low for a bearish pattern), so wait for that before entering. Shown as ✓ and the date it formed."],
  ["broke", "↗ Broke out", "After the pattern formed, the price closed above its high (below its low for a bearish pattern), so the expected move has started. Stronger than Confirmed, but the entry may be a little late. Shown as ↗ formed date → broke-out date."],
  ["forming", "◔ Forming", "Found on today's open candle using the live price. It can change or disappear until the 3:30 PM close."],
];

function inUniverse(r: LiveRow, u: Universe): boolean {
  if (u === "n500") return true;
  if (u === "wl") return !!r.watch;
  return r.cap === u;
}

function passes(r: LiveRow, state: StateFilter, side: Side, pattern: string | null, cf: ConfirmFilter): boolean {
  const st = state === "all" || (state === "forming" ? r.state === "forming" : r.state !== "forming");
  return st && (side === "all" || r.side === side) && (!pattern || r.pattern === pattern) && (!cf.top || !!r.edge?.rank) && passesConfirm(r.checks, cf);
}

const rank = (r: LiveRow) => (r.edge ? 0 : 2) + (r.state === "triggered" ? 0 : 1);

/** Sort: stocks where one of their own top patterns formed first (best profit per trade
 * first), then broke out, then more same-direction patterns, then more confirmations, then
 * newest; mixed and neutral-only stocks last. Inside a stock its top patterns come first. With
 * confirmation filters on, a stock shows when any of its patterns passes. */
export function groupLive(rows: LiveRow[], state: StateFilter, side: Side, universe: Universe, pattern: string | null = null, cf: ConfirmFilter = NO_FILTER): StockGroup[] {
  const by = new Map<string, LiveRow[]>();
  for (const r of rows) {
    if (!inUniverse(r, universe)) continue;
    const list = by.get(r.symbol) ?? [];
    list.push(r);
    by.set(r.symbol, list);
  }
  const groups: (StockGroup & { tier: number; best: number; strength: number; confirms: number; newest: string })[] = [];
  for (const [symbol, all] of by) {
    const kept = all.filter((r) => passes(r, state, side, pattern, cf)).sort((a, b) => rank(a) - rank(b) || b.day.localeCompare(a.day) || a.pattern_name.localeCompare(b.pattern_name));
    if (!kept.length) continue;
    const bull = all.filter((r) => r.side === "bull").length;
    const bear = all.filter((r) => r.side === "bear").length;
    const mixed = bull > 0 && bear > 0;
    const brokeOut = kept.some((r) => r.state === "triggered");
    const onlyNeutral = bull + bear === 0;
    const tops = kept.filter((r) => r.edge);
    groups.push({
      symbol,
      name: all[0].name,
      rows: kept,
      mixed,
      brokeOut,
      lean: mixed ? { side: "mixed", n: kept.length } : { side: kept.some((r) => r.side === "bull") ? "bull" : kept.some((r) => r.side === "bear") ? "bear" : "neutral", n: kept.length },
      tier: tops.length ? -1 : mixed || onlyNeutral ? 2 : brokeOut ? 0 : 1,
      best: Math.max(-Infinity, ...tops.map((r) => r.edge?.avg ?? -Infinity)),
      strength: Math.max(bull, bear),
      confirms: Math.max(...kept.map((r) => r.checks?.n ?? 0)),
      newest: kept.reduce((m, r) => (r.day > m ? r.day : m), ""),
    });
  }
  groups.sort((a, b) => a.tier - b.tier || (a.tier === -1 ? b.best - a.best : 0) || b.strength - a.strength || b.confirms - a.confirms || b.newest.localeCompare(a.newest) || a.symbol.localeCompare(b.symbol));
  return groups.map(({ symbol, name, rows: r, mixed, brokeOut, lean }) => ({ symbol, name, rows: r, mixed, brokeOut, lean }));
}

/** A card's lead pattern and the rest: the stock's own top pattern (★, best rank) first, then
 * broke out, then the most confirmations. The rest go by confirmations, most first. */
export function splitBest(rows: LiveRow[]): { best: LiveRow; rest: LiveRow[] } {
  const n = (r: LiveRow) => r.checks?.n ?? -1;
  const lead = (a: LiveRow, b: LiveRow) => (a.edge?.rank ?? 99) - (b.edge?.rank ?? 99) || (a.state === "triggered" ? 0 : 1) - (b.state === "triggered" ? 0 : 1) || n(b) - n(a);
  const best = rows.reduce((m, r) => (lead(r, m) < 0 ? r : m));
  return { best, rest: rows.filter((r) => r !== best).sort((a, b) => n(b) - n(a)) };
}

/** How many stocks show each pattern under the current filters (for the pattern list). */
export function stocksPerPattern(groups: StockGroup[]): Map<string, number> {
  const c = new Map<string, number>();
  for (const g of groups) for (const p of new Set(g.rows.map((r) => r.pattern))) c.set(p, (c.get(p) ?? 0) + 1);
  return c;
}
