/** Pattern Lab maths: shape diagrams, return histogram, ranking, chart markers. Pure. */

import type { Occurrence, PatternInfo, PatternSide, PatternStat } from "@/lib/patterns/types";

export const SIDE_COLOR: Record<PatternSide, string> = { bull: "#10b981", bear: "#f43f5e", neutral: "#a78bfa" };
export const SIDE_LABEL: Record<PatternSide, string> = { bull: "Bullish", bear: "Bearish", neutral: "Neutral" };

export type CandleBox = { x: number; w: number; wickTop: number; wickBottom: number; bodyTop: number; bodyH: number; up: boolean };

/** The textbook candles of a pattern laid out in a w x h box (0-100 prices, top = high). */
export function shapeBoxes(shape: number[][], w: number, h: number, pad = 4): CandleBox[] {
  if (!shape.length) return [];
  const hi = Math.max(...shape.map((c) => c[1]));
  const lo = Math.min(...shape.map((c) => c[2]));
  const span = hi - lo || 1;
  const y = (v: number) => pad + ((hi - v) / span) * (h - pad * 2);
  const slot = (w - pad * 2) / shape.length;
  const cw = Math.min(slot * 0.55, 22);
  return shape.map(([o, hi1, lo1, c], i) => {
    const top = y(Math.max(o, c));
    const bottom = y(Math.min(o, c));
    return {
      x: pad + slot * i + (slot - cw) / 2,
      w: cw,
      wickTop: y(hi1),
      wickBottom: y(lo1),
      bodyTop: top,
      bodyH: Math.max(bottom - top, 1.5),
      up: c >= o,
    };
  });
}

export type Bin = { from: number; to: number; n: number };

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** Returns in equal-width bins (0 is always an edge, so wins and losses never share a bin). */
export function histogram(values: number[], bins = 12): Bin[] {
  if (!values.length) return [];
  const lo = Math.min(...values, 0);
  const hi = Math.max(...values, 0);
  const span = hi - lo || 1;
  let step = span / bins;
  const mag = 10 ** Math.floor(Math.log10(step));
  step = Math.ceil(step / mag) * mag;
  const start = Math.floor(lo / step) * step;
  const out: Bin[] = [];
  for (let a = start; a < hi + 1e-9 || out.length === 0; a += step) out.push({ from: round(a), to: round(a + step), n: 0 });
  for (const v of values) {
    const k = Math.min(out.length - 1, Math.max(0, Math.floor((v - start) / step)));
    out[k].n += 1;
  }
  return out;
}

/** Patterns worth a look on this stock: enough trades, best edge first. */
export function ranked(stats: PatternStat[], minTrades = 5): PatternStat[] {
  return stats.filter((s) => s.trades >= minTrades && s.edge !== null).sort((a, b) => (b.edge ?? 0) - (a.edge ?? 0) || b.trades - a.trades);
}

export type Marker = { time: number; position: "aboveBar" | "belowBar" | "inBar"; color: string; shape: "arrowUp" | "arrowDown" | "circle"; text: string };

/** "Bullish Engulfing" -> "BE", "Hammer" -> "H". */
export function initials(name: string): string {
  return name
    .replace(/[^A-Za-z ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 3);
}

/** Chart markers for occurrences (times moved to the chart's clock by `shift`). */
export function markers(occ: Occurrence[], info: Map<string, PatternInfo>, shift: (t: number) => number, focus: string | null): Marker[] {
  return occ
    .filter((o) => !focus || o.pattern === focus)
    .map((o): Marker => {
      const p = info.get(o.pattern);
      return {
        time: shift(o.end_t),
        position: o.side === "bull" ? "belowBar" : o.side === "bear" ? "aboveBar" : "inBar",
        color: SIDE_COLOR[o.side],
        shape: o.side === "bull" ? "arrowUp" : o.side === "bear" ? "arrowDown" : "circle",
        text: focus ? "" : p ? initials(p.name) : o.pattern,
      };
    })
    .sort((a, b) => a.time - b.time);
}

/** Win-rate ring: SVG dash array for a circle of radius r. */
export function ringDash(pct: number, r: number): string {
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct)) / 100;
  return `${(c * v).toFixed(2)} ${(c * (1 - v)).toFixed(2)}`;
}
