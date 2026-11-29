/** The row's small chart: the last daily candles, with the pattern's candles marked. */

import type { LiveRow, MiniBar } from "@/lib/patterns/types";

export type MiniPlan = { bars: MiniBar[]; marked: Set<number>; today: boolean };

/** `size(pattern)` is how many candles the pattern spans. A pattern on today's candle (not stored
 * yet) adds an empty "today" slot at the end, index `bars.length`. */
export function miniPlan(bars: MiniBar[], rows: LiveRow[], size: (pattern: string) => number): MiniPlan {
  const last = bars.at(-1)?.t ?? "";
  const today = rows.some((r) => (r.formed ?? r.day) > last);
  const marked = new Set<number>();
  for (const r of rows) {
    const end = r.formed ?? r.day;
    const at = end > last ? bars.length : bars.findIndex((b) => b.t === end);
    if (at < 0) continue;
    for (let i = Math.max(0, at - size(r.pattern) + 1); i <= at; i++) marked.add(i);
  }
  return { bars, marked, today };
}
