/** Holdings summary, sorting and sparkline maths for the Groww-style paper page. Pure. */

import type { ApiCandle } from "@/lib/api";
import type { Holding } from "@/lib/paper/types";

const p100 = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);
const rs = (paise: number) => (paise / 100).toFixed(2);
const pct = (num: number, den: number) => (den ? ((num / den) * 100).toFixed(2) : "0.00");

export type HoldingsSummary = { count: number; value: string; invested: string; total: string; totalPct: string; day: string; dayPct: string };

/** Current value, invested, total and 1D returns, summed to the paisa. 1D % is against yesterday's value. */
export function summarize(rows: Holding[]): HoldingsSummary {
  let value = 0;
  let invested = 0;
  let day = 0;
  for (const h of rows) {
    invested += p100(h.invested);
    value += p100(h.value ?? h.invested);
    day += p100(h.day_change);
  }
  return { count: rows.length, value: rs(value), invested: rs(invested), total: rs(value - invested), totalPct: pct(value - invested, invested), day: rs(day), dayPct: pct(day, value - day) };
}

export type SortKey = "name" | "value" | "returns" | "returnsPct" | "day";

export const SORTS: { id: SortKey; label: string }[] = [
  { id: "value", label: "Current value" },
  { id: "returns", label: "Returns (₹)" },
  { id: "returnsPct", label: "Returns (%)" },
  { id: "day", label: "1D returns" },
  { id: "name", label: "Name (A-Z)" },
];

export function sortHoldings(rows: Holding[], key: SortKey): Holding[] {
  const by: Record<SortKey, (h: Holding) => number> = {
    name: () => 0,
    value: (h) => -Number(h.value ?? h.invested),
    returns: (h) => -Number(h.pnl),
    returnsPct: (h) => -Number(h.pnl_pct),
    day: (h) => -Number(h.day_change),
  };
  const out = [...rows];
  if (key === "name") return out.sort((a, b) => (a.name || a.symbol).localeCompare(b.name || b.symbol));
  return out.sort((a, b) => by[key](a) - by[key](b) || a.symbol.localeCompare(b.symbol));
}

/** What the right column of a holding shows; the "<>" button cycles through these. */
export type ValueMode = "current" | "returns" | "day";
export const VALUE_MODES: { id: ValueMode; label: string }[] = [
  { id: "current", label: "Current (invested)" },
  { id: "returns", label: "Returns (%)" },
  { id: "day", label: "1D returns (%)" },
];
export function nextMode(m: ValueMode): ValueMode {
  const i = VALUE_MODES.findIndex((x) => x.id === m);
  return VALUE_MODES[(i + 1) % VALUE_MODES.length].id;
}

/** The last session's closes and the close before it (the dashed baseline), from 15m candles. */
export function lastSession(candles: ApiCandle[]): { closes: number[]; base: number | null } {
  if (!candles.length) return { closes: [], base: null };
  const day = (t: number) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
  const last = day(candles[candles.length - 1].t);
  const first = candles.findIndex((c) => day(c.t) === last);
  return { closes: candles.slice(first).map((c) => Number(c.c)), base: first > 0 ? Number(candles[first - 1].c) : null };
}

/** SVG points for a sparkline of `values` (plus the baseline) in a w x h box. */
export function sparkPath(values: number[], base: number | null, w: number, h: number): { points: string; baseY: number | null } {
  if (values.length < 2) return { points: "", baseY: null };
  const all = base === null ? values : [...values, base];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const y = (v: number) => Math.round((h - 2 - ((v - lo) / span) * (h - 4)) * 10) / 10;
  const step = w / (values.length - 1);
  return { points: values.map((v, i) => `${Math.round(i * step * 10) / 10},${y(v)}`).join(" "), baseY: base === null ? null : y(base) };
}
