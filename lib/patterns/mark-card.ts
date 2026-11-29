/** Pro chart pattern marks: which ones to show, and the words on a mark's card. */

import { date, pct } from "@/lib/patterns/format";
import type { PatternMark, PatternTrade } from "@/lib/patterns/types";
import { OUTCOME_LABEL } from "@/lib/patterns/view";

export type MarkFilter = "off" | "all" | "bull" | "bear" | "neutral";

export const MARK_FILTERS: [MarkFilter, string][] = [
  ["off", "Off"],
  ["all", "All"],
  ["bull", "Bullish"],
  ["bear", "Bearish"],
  ["neutral", "Neutral"],
];

export const MARK_FILTER_KEY = "tl.chart.patterns";

export function readMarkFilter(raw: string | null): MarkFilter {
  return MARK_FILTERS.some(([v]) => v === raw) ? (raw as MarkFilter) : "off";
}

export function filterMarks(marks: PatternMark[], mode: MarkFilter): PatternMark[] {
  if (mode === "off") return [];
  return mode === "all" ? marks : marks.filter((m) => m.side === mode);
}

/** The marks on one candle (a click lands on a candle's time). */
export function marksAt(marks: PatternMark[], t: number): PatternMark[] {
  return marks.filter((m) => m.t === t);
}

/** The trade's result after charges: "Target hit on 3 Dec 26 · +5.80%". */
export function resultText(t: PatternTrade): string {
  if (t.outcome === "open") return `Still open · ${pct(t.ret)} so far`;
  return `${OUTCOME_LABEL[t.outcome] ?? t.outcome} on ${date(t.exit_t)} · ${pct(t.ret)}`;
}
