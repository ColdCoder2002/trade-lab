/** The 7 confirmations: rows for the checks panel, the one-line summary, the list filters and
 * the Pattern Lab's win rate recomputed for appearances with enough confirmations. Pure. */

import type { CheckLimits, Checks, Occurrence, PatternResult, PatternSide, PatternStat } from "@/lib/patterns/types";

export const DEFAULT_LIMITS: CheckLimits = { volume_x: 1.5, delivery_x: 1.5, candle_x: 1, level_pct: 3, rsi_bull_max: 40, rsi_bear_min: 60, market_days: 20 };

export type Tone = "hi" | "mid" | "lo";
export const tone = (n: number): Tone => (n >= 5 ? "hi" : n >= 3 ? "mid" : "lo");
export const word = (n: number) => (n >= 5 ? "Strong" : n >= 3 ? "Fair" : "Weak");

export type CheckRow = { name: string; ok: boolean | null; value: string; need: string };
export type CheckGroup = { title: string; rows: CheckRow[] };

const x = (v: number | null | undefined) => (v == null ? null : `${+v.toFixed(2)}×`);
const num = (v: number) => +v.toFixed(2);

/** The panel's rows in three groups. Missing data reads "no data". */
export function checkGroups(c: Checks, side: PatternSide, lim: CheckLimits = DEFAULT_LIMITS): CheckGroup[] {
  const up = side !== "bear";
  const ok = (i: number) => c.ok[i] ?? null;
  const nd = "no data";
  const vol = x(c.volume);
  const dlv = x(c.delivery);
  const dma = c.close != null && c.dma != null ? `${c.close > c.dma ? "above" : "below"} 200 DMA` : nd;
  const level = c.level != null && c.level_away != null ? `₹${c.level.toFixed(2)} · ${Math.abs(c.level_away).toFixed(1)}% away` : nd;
  const mkt = c.market != null ? `${c.market > 0 ? "+" : c.market < 0 ? "−" : ""}${Math.abs(c.market).toFixed(1)}% in ${lim.market_days}d` : nd;
  return [
    {
      title: "Strength",
      rows: [
        { name: "Volume", ok: ok(0), value: vol ? `${vol} avg` : nd, need: `${num(lim.volume_x)}×` },
        { name: "Delivery", ok: ok(1), value: dlv ? `${dlv} avg${c.delivery_pct != null ? ` · ${Math.round(c.delivery_pct)}%` : ""}` : nd, need: `${num(lim.delivery_x)}×` },
        { name: "Candle size", ok: ok(2), value: x(c.candle) ? `${x(c.candle)} avg` : nd, need: `${num(lim.candle_x)}×` },
      ],
    },
    {
      title: "Location",
      rows: [
        { name: "Trend", ok: ok(3), value: dma, need: side === "neutral" ? "—" : up ? "above" : "below" },
        { name: up ? "Support" : "Resistance", ok: ok(4), value: level, need: side === "neutral" ? "—" : `≤${num(lim.level_pct)}%` },
        { name: "RSI (14)", ok: ok(5), value: c.rsi != null ? `${Math.round(c.rsi)}` : nd, need: side === "neutral" ? "—" : up ? `≤${num(lim.rsi_bull_max)}` : `≥${num(lim.rsi_bear_min)}` },
      ],
    },
    { title: "Market", rows: [{ name: "Nifty 50", ok: ok(6), value: mkt, need: side === "neutral" ? "—" : up ? "up" : "down" }] },
  ];
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** One line: what backs the pattern and what goes against it. */
export function verdict(c: Checks, side: PatternSide): string {
  const up = side !== "bear";
  const [vol, dlv, , trend, level, rsi, market] = c.ok;
  const good: string[] = [];
  const bad: string[] = [];
  if (vol && dlv) good.push("high volume and delivery");
  else if (vol) good.push("high volume");
  else if (dlv) good.push("high delivery");
  else if (vol === false) bad.push("low volume");
  if (side !== "neutral") {
    if (trend) good.push(up ? "uptrend" : "downtrend");
    else if (trend === false) bad.push("against the trend");
    if (level) good.push(`at ${up ? "support" : "resistance"}`);
    else if (level === false) bad.push(`far from ${up ? "support" : "resistance"}`);
    if (rsi) good.push(up ? "oversold" : "overbought");
    else if (rsi === false) bad.push(up ? "not oversold" : "not overbought");
    if (market) good.push(`market ${up ? "rising" : "falling"}`);
    else if (market === false) bad.push(`market ${up ? "falling" : "rising"}`);
  }
  if (good.length && bad.length) return `${cap(good.join(", "))}; but ${bad.join(", ")}.`;
  if (good.length) return `${cap(good.join(", "))}.`;
  if (bad.length) return `${cap(bad.join(", "))}.`;
  return "Not enough data yet.";
}

// --- list filters ---

/** `top`: only the stock's own top patterns (★, from the weekly job); checked on the row, not
 * on its confirmations. */
export type ConfirmFilter = { min: number; volume: number; delivery: number; trend: boolean; level: boolean; top: boolean };
export const NO_FILTER: ConfirmFilter = { min: 0, volume: 0, delivery: 0, trend: false, level: false, top: false };

const checkFilters = (f: ConfirmFilter) => (f.min ? 1 : 0) + (f.volume ? 1 : 0) + (f.delivery ? 1 : 0) + (f.trend ? 1 : 0) + (f.level ? 1 : 0);
export const activeFilters = (f: ConfirmFilter) => checkFilters(f) + (f.top ? 1 : 0);

/** A pattern passes when its confirmations meet every check filter that is on (no checks yet =
 * fails any of them). The ★ filter is applied by the caller, which has the row. */
export function passesConfirm(c: Checks | null | undefined, f: ConfirmFilter): boolean {
  if (!checkFilters(f)) return true;
  if (!c) return false;
  if (c.n < f.min) return false;
  if (f.volume && (c.volume ?? 0) < f.volume) return false;
  if (f.delivery && (c.delivery ?? 0) < f.delivery) return false;
  if (f.trend && c.ok[3] !== true) return false;
  if (f.level && c.ok[4] !== true) return false;
  return true;
}

// --- Pattern Lab ---

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A pattern's record counting only appearances with at least `min` confirmations. */
export function restat(s: PatternStat, occ: Occurrence[], min: number): PatternStat {
  const mine = occ.filter((o) => o.pattern === s.pattern && (o.checks?.n ?? 0) >= min);
  const done = mine.flatMap((o) => (o.trade && o.trade.outcome !== "open" ? [o.trade] : []));
  const r = done.map((t) => t.ret);
  const wins = r.filter((v) => v > 0);
  const losses = r.filter((v) => v <= 0);
  const notTaken: PatternStat["not_taken"] = {};
  for (const o of mine) if (!o.trade && o.skipped) notTaken[o.skipped] = (notTaken[o.skipped] ?? 0) + 1;
  const n = r.length;
  return {
    ...s,
    seen: mine.length,
    trades: n,
    wins: wins.length,
    losses: n - wins.length,
    open: mine.filter((o) => o.trade?.outcome === "open").length,
    win_rate: n ? Math.round((wins.length / n) * 1000) / 10 : null,
    avg_ret: n ? r2(r.reduce((a, b) => a + b, 0) / n) : null,
    avg_win: wins.length ? r2(wins.reduce((a, b) => a + b, 0) / wins.length) : null,
    avg_loss: losses.length ? r2(losses.reduce((a, b) => a + b, 0) / losses.length) : null,
    best: n ? Math.max(...r) : null,
    worst: n ? Math.min(...r) : null,
    avg_bars: n ? Math.round((done.reduce((a, t) => a + t.bars, 0) / n) * 10) / 10 : null,
    profit_factor: losses.some((v) => v < 0) ? r2(wins.reduce((a, b) => a + b, 0) / -losses.reduce((a, b) => a + b, 0)) : null,
    targets: done.filter((t) => t.outcome === "target").length,
    stops: done.filter((t) => t.outcome === "stop").length,
    trails: done.filter((t) => t.outcome === "trail").length,
    time_exits: done.filter((t) => t.outcome === "time").length,
    not_taken: notTaken,
    up_after: mine.filter((o) => (o.after ?? 0) > 0).length,
    down_after: mine.filter((o) => (o.after ?? 0) < 0).length,
  };
}

/** The Lab's result counting only appearances with at least `min` confirmations (0 = all). */
export function confirmView(r: PatternResult, min: number): PatternResult {
  if (!min) return r;
  const occurrences = r.occurrences.filter((o) => (o.checks?.n ?? 0) >= min);
  const stats = r.stats.map((s) => restat(s, r.occurrences, min)).filter((s) => s.seen > 0);
  return { ...r, occurrences, stats };
}
