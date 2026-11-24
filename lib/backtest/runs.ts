/** Saved runs list: search, tag filter, sort. */

import type { RunItem } from "@/lib/backtest/types";

export type RunSort = "recent" | "return" | "cagr" | "drawdown";

export function runTags(runs: RunItem[]): string[] {
  return [...new Set(runs.flatMap((r) => r.tags))].sort();
}

export function filterRuns(runs: RunItem[], text: string, tag: string | null): RunItem[] {
  const q = text.trim().toLowerCase();
  return runs.filter(
    (r) =>
      (!tag || r.tags.includes(tag)) &&
      (!q || [r.symbol, r.strategy_name, r.name, r.notes, ...r.tags].some((v) => v.toLowerCase().includes(q))),
  );
}

export function sortRuns(runs: RunItem[], by: RunSort): RunItem[] {
  const n = (v: string) => Number(v);
  const key: Record<RunSort, (r: RunItem) => number> = {
    recent: (r) => -new Date(r.used_at).getTime(),
    return: (r) => -n(r.summary.return_pct),
    cagr: (r) => -n(r.summary.cagr_pct),
    drawdown: (r) => n(r.summary.max_drawdown_pct),
  };
  return [...runs].sort((a, b) => key[by](a) - key[by](b) || b.id - a.id);
}
