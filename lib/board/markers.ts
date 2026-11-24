/** Where on a daily chart each board signal started (board day minus its age in candles). */

import type { BoardHit } from "@/lib/board/types";

export type SignalMark = { index: number; names: string[] };

/** `days` are the chart's candle dates (YYYY-MM-DD, oldest first). */
export function signalMarks(days: string[], boardDay: string, hits: BoardHit[]): SignalMark[] {
  let last = -1;
  for (let i = days.length - 1; i >= 0; i--)
    if (days[i] <= boardDay) {
      last = i;
      break;
    }
  if (last < 0) return [];
  const by = new Map<number, string[]>();
  for (const h of hits) {
    const i = last - h.age;
    if (i >= 0) by.set(i, [...(by.get(i) ?? []), h.name]);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([index, names]) => ({ index, names }));
}
