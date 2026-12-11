/** B / S marks of paper fills on a candle chart. Pure helpers. */

import type { FnoMark, FnoPaper } from "@/lib/fno/paper";

export type TradeMark = { ts: number; side: "buy" | "sell"; text: string };
/** A horizontal line on an option chart: the open position's entry, stop or target. */
export type PriceLevel = { price: number; kind: "entry" | "stop" | "target"; title: string };

/** Each mark moved to the start of the candle it happened in (`starts` = candle start times,
 * rising). Marks before the first candle are dropped; the result is in time order. */
export function snapMarks(starts: number[], marks: TradeMark[]): (TradeMark & { at: number })[] {
  if (!starts.length) return [];
  const out: (TradeMark & { at: number })[] = [];
  for (const m of marks) {
    if (m.ts < starts[0]) continue;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= m.ts) lo = mid;
      else hi = mid - 1;
    }
    out.push({ ...m, at: starts[lo] });
  }
  return out.sort((a, b) => a.at - b.at || a.ts - b.ts);
}

/** Paper fills as chart marks: on the Nifty chart every fill with its option ("B 25,900 CE"),
 * on an option's own chart only its fills with the price ("S 80.00"). */
export function tradeMarks(marks: FnoMark[] | undefined, token?: string): TradeMark[] {
  return (marks ?? [])
    .filter((m) => token === undefined || m.token === token)
    .map((m) => {
      const what = token === undefined ? `${Number(m.strike).toLocaleString("en-IN")} ${m.opt}` : Number(m.price).toFixed(2);
      return { ts: m.ts, side: m.side, text: `${m.side === "buy" ? "B" : "S"} ${what}` };
    });
}

/** Entry / stop / target lines of the open position(s) in one option. */
export function positionLevels(paper: FnoPaper | undefined, token: string): PriceLevel[] {
  const out: PriceLevel[] = [];
  for (const p of paper?.positions ?? []) {
    if (p.token !== token || !p.qty) continue;
    const lots = Math.abs(p.qty) / p.lot_size;
    if (p.avg !== null) out.push({ price: Number(p.avg), kind: "entry", title: `${p.qty > 0 ? "Long" : "Short"} ${lots} lot${lots === 1 ? "" : "s"}` });
    if (p.stop !== null) out.push({ price: Number(p.stop), kind: "stop", title: p.trail !== null ? "Trailing SL" : "SL" });
    if (p.target !== null) out.push({ price: Number(p.target), kind: "target", title: "Target" });
  }
  return out;
}
