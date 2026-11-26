/** Portfolio analysis page maths: time ranges, the value / invested chart, donut arcs, comparison text. Pure. */

import type { AnalysisPoint, Returns } from "@/lib/paper/types";

export type RangeId = "1M" | "6M" | "1Y" | "3Y" | "5Y" | "All";
export const RANGES: RangeId[] = ["1M", "6M", "1Y", "3Y", "5Y", "All"];
const MONTHS: Record<RangeId, number | null> = { "1M": 1, "6M": 6, "1Y": 12, "3Y": 36, "5Y": 60, All: null };

/** Points inside the range, counted back from the last point. */
export function inRange(points: AnalysisPoint[], range: RangeId): AnalysisPoint[] {
  const months = MONTHS[range];
  if (!points.length || months === null) return points;
  const end = new Date(`${points[points.length - 1].day}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() - months);
  const from = end.toISOString().slice(0, 10);
  return points.filter((p) => p.day >= from);
}

export type Plot = { value: string; invested: string; xs: number[]; yValue: number[]; yInvested: number[]; min: number; max: number };

/** Both lines on one scale (they share a unit), padded 8% so they never touch the edges. */
export function plot(points: AnalysisPoint[], w: number, h: number): Plot | null {
  if (points.length < 2) return null;
  const v = points.map((p) => Number(p.value));
  const inv = points.map((p) => Number(p.invested));
  let lo = Math.min(...v, ...inv);
  let hi = Math.max(...v, ...inv);
  const pad = (hi - lo || hi || 1) * 0.08;
  lo -= pad;
  hi += pad;
  const x = (i: number) => Math.round((i / (points.length - 1)) * w * 10) / 10;
  const y = (n: number) => Math.round((h - ((n - lo) / (hi - lo)) * h) * 10) / 10;
  const xs = points.map((_, i) => x(i));
  const yValue = v.map(y);
  const yInvested = inv.map(y);
  const line = (ys: number[]) => xs.map((xx, i) => `${i ? "L" : "M"}${xx},${ys[i]}`).join(" ");
  return { value: line(yValue), invested: line(yInvested), xs, yValue, yInvested, min: lo, max: hi };
}

/** Nearest point index to an x position. */
export function nearest(xs: number[], x: number): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
  return best;
}

/** Donut segments as SVG arc paths, with a small gap between them. Angles start at 12 o'clock. */
export function arcs(values: number[], r: number, inner: number, gapDeg = 1.5, sweep = 360, startDeg = 0): string[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  const rad = (d: number) => ((d - 90) * Math.PI) / 180;
  const pt = (rr: number, d: number) => `${(r + rr * Math.cos(rad(d))).toFixed(2)},${(r + rr * Math.sin(rad(d))).toFixed(2)}`;
  const shown = values.filter((v) => v > 0).length;
  const gap = shown > 1 ? gapDeg : 0;
  let at = startDeg;
  return values.map((v) => {
    const span = (v / total) * sweep;
    const a0 = at + gap / 2;
    const a1 = at + Math.max(span - gap / 2, gap / 2 + 0.01);
    at += span;
    if (v <= 0) return "";
    if (span >= 359.99) {
      // A full ring cannot be one arc: draw two halves.
      return `M${pt(r, 0)} A${r},${r} 0 1 1 ${pt(r, 180)} A${r},${r} 0 1 1 ${pt(r, 360)} M${pt(inner, 0)} A${inner},${inner} 0 1 0 ${pt(inner, 180)} A${inner},${inner} 0 1 0 ${pt(inner, 360)} Z`;
    }
    const large = a1 - a0 > 180 ? 1 : 0;
    return `M${pt(r, a0)} A${r},${r} 0 ${large} 1 ${pt(r, a1)} L${pt(inner, a1)} A${inner},${inner} 0 ${large} 0 ${pt(inner, a0)} Z`;
  });
}

/** "NIFTY 50 has outperformed your portfolio by 8.33%" (or the other way round). */
export function verdict(mine: Returns, nifty: Returns): { text: string; good: boolean } | null {
  const useX = mine.xirr !== null && nifty.xirr !== null;
  const a = Number(useX ? mine.xirr : mine.absolute);
  const b = Number(useX ? nifty.xirr : nifty.absolute);
  if ((useX ? mine.xirr : mine.absolute) === null || (useX ? nifty.xirr : nifty.absolute) === null) return null;
  const diff = Math.abs(a - b).toFixed(2);
  if (a >= b) return { text: `Your portfolio has outperformed NIFTY 50 by ${diff}%`, good: true };
  return { text: `NIFTY 50 has outperformed your portfolio by ${diff}%`, good: false };
}
