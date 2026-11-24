/** Signal Journal reports: how the suggestions did, overall and by group. */

import type { Horizon, JournalEntry } from "@/lib/journal/types";

export const ENOUGH = 50; // fewer results than this: too early to judge

const ret = (e: JournalEntry, h: Horizon) => (h === 5 ? e.r5 : h === 10 ? e.r10 : e.r20);
const nifty = (e: JournalEntry, h: Horizon) => (h === 5 ? e.n5 : h === 10 ? e.n10 : e.n20);

/** The move in the suggested direction (a fall is a gain for a sell signal), in %. */
export function gain(e: JournalEntry, h: Horizon): number | null {
  const r = ret(e, h);
  return r === null ? null : ((e.side === "bull" ? r : -r) / 100);
}

/** Gain beyond what the Nifty 50 did over the same days, in % points. */
export function edge(e: JournalEntry, h: Horizon): number | null {
  const r = ret(e, h);
  const n = nifty(e, h);
  if (r === null || n === null) return null;
  return (e.side === "bull" ? r - n : n - r) / 100;
}

export type Stats = { count: number; results: number; hitRate: number | null; avgGain: number | null; avgEdge: number | null; targets: number; stops: number; enough: boolean };

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

export function stats(entries: JournalEntry[], h: Horizon): Stats {
  const gains = entries.map((e) => gain(e, h)).filter((v): v is number => v !== null);
  const edges = entries.map((e) => edge(e, h)).filter((v): v is number => v !== null);
  return {
    count: entries.length,
    results: gains.length,
    hitRate: gains.length ? (gains.filter((g) => g > 0).length / gains.length) * 100 : null,
    avgGain: mean(gains),
    avgEdge: mean(edges),
    targets: entries.filter((e) => e.first_hit === "TARGET").length,
    stops: entries.filter((e) => e.first_hit === "SL").length,
    enough: gains.length >= ENOUGH,
  };
}

export const scoreBand = (e: JournalEntry) => (e.score === null ? "Own picks" : e.score >= 70 ? "70+" : e.score >= 60 ? "60-69" : "40-59");
export const moodLabel = (m: string) => ({ up: "Market up", down: "Market down", sideways: "Sideways" })[m] ?? "Unknown";
export const month = (e: JournalEntry) => e.day.slice(0, 7);

/** Indian financial year quarter of the signal day, e.g. "FY 2026-27 Q1" (Apr-Jun). */
export function fyQuarter(day: string): string {
  const [y, m] = day.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  const q = m >= 4 ? Math.floor((m - 4) / 3) + 1 : 4;
  return `FY ${start}-${String(start + 1).slice(2)} Q${q}`;
}

export type Group = { key: string; stats: Stats };

/** Stats per group; an entry with several keys (e.g. strategies) counts in each. Largest first. */
export function groupBy(entries: JournalEntry[], h: Horizon, keys: (e: JournalEntry) => string[]): Group[] {
  const m = new Map<string, JournalEntry[]>();
  for (const e of entries) for (const k of keys(e)) m.set(k, [...(m.get(k) ?? []), e]);
  return [...m.entries()].map(([key, list]) => ({ key, stats: stats(list, h) })).sort((a, b) => b.stats.count - a.stats.count || a.key.localeCompare(b.key));
}
