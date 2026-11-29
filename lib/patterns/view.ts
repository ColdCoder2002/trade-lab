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

/** Patterns worth a look on this stock: enough closed trades, best profit per trade (after
 * charges) first; a high win rate with small wins and big losses does not rank high. */
export function ranked(stats: PatternStat[], minTrades = 3): PatternStat[] {
  return stats.filter((s) => s.trades >= minTrades && s.avg_ret !== null).sort((a, b) => (b.avg_ret ?? 0) - (a.avg_ret ?? 0) || b.trades - a.trades);
}

export const SKIP_LABEL: Record<string, string> = {
  neutral: "Neutral pattern: no direction to trade",
  bearish: "Bearish pattern: shown for information, not traded (no overnight shorts in cash)",
  no_target: "No swing high above the entry (no room to the target)",
  no_room: "Opened past the stop",
  untriggered: "Price did not cross the pattern's high within 2 days",
  gap: "Opened more than 1 ATR above the pattern's high (too late to buy)",
  too_wide: "Stop more than 3 ATR away",
  no_atr: "Not enough history",
  too_close: "Target under 1.5R: not worth the risk",
};

export const OUTCOME_LABEL: Record<string, string> = { target: "Target hit", stop: "Stop-loss hit", trail: "Trailing SL hit", time: "Sold after the time limit", open: "Still open" };
export const OUTCOME_SHORT: Record<string, string> = { target: "Target", stop: "Stop-loss", trail: "Trailing SL", time: "Time exit", open: "Open" };
/** Text colour of an outcome: a trailing or time exit is coloured by its result. */
export function outcomeTone(outcome: string, ret: number): string {
  if (outcome === "open") return "text-sky-300";
  if (outcome === "target") return "text-emerald-400";
  if (outcome === "stop") return "text-rose-400";
  return ret > 0 ? "text-emerald-400" : "text-rose-400";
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

export const SKIP_SHORT: Record<string, string> = {
  neutral: "neutral",
  bearish: "bearish, info only",
  no_target: "no swing above",
  no_room: "gap past stop",
  untriggered: "no breakout",
  gap: "gapped too far",
  too_wide: "stop too far",
  no_atr: "short history",
  too_close: "target too close",
};

/** Fallback until the backtest answers; the API sends the text built from backend/analytics/patterns/rules.py. */
export const RULE_TEXT =
  "Stop-loss just under the pattern's low (0.2 ATR below it). Target = 2x the risk, or the last swing high when nearer; no trade when it is under 1.5R; sold after 15 days if neither is hit. Trailing: from +1R the stop moves to the entry, then 2 ATR behind the best price, 30 days at most. Breakout buys need the high crossed within 2 days and are skipped after a gap of more than 1 ATR. Bullish patterns only. ₹1,00,000 a trade; returns are after charges and slippage.";

export type StateFilter = "all" | "forming" | "confirmed";
