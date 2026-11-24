/** Multi-stock run: combine per-stock results into one portfolio. */

import type { MultiStock, MultiTrade } from "@/lib/backtest/types";

export const MULTI_BATCH = 25;

export type Point = { t: number; v: number }; // v = value as a multiple of the starting capital
export type Mode = "equal" | "shared";

const WEEK = 7 * 86400;
const IST = 19800;
/** Same ISO week for every stock even when their last trading day differs (holidays). */
export const weekKey = (t: number) => Math.floor((t + IST + 3 * 86400) / WEEK);

/** Equal capital per stock: each stock's line (cash before it starts), averaged week by week. */
export function combineEqual(stocks: MultiStock[]): Point[] {
  if (!stocks.length) return [];
  const weeks = new Map<number, number>(); // week -> a timestamp in it
  const lines = stocks.map((s) => {
    const m = new Map<number, number>();
    for (const [t, v] of s.equity) {
      m.set(weekKey(t), v);
      if (!weeks.has(weekKey(t)) || weeks.get(weekKey(t))! < t) weeks.set(weekKey(t), t);
    }
    return m;
  });
  const keys = [...weeks.keys()].sort((a, b) => a - b);
  const last = lines.map(() => 1);
  return keys.map((k) => {
    lines.forEach((m, i) => {
      if (m.has(k)) last[i] = m.get(k)!;
    });
    return { t: weeks.get(k)!, v: last.reduce((a, b) => a + b, 0) / last.length };
  });
}

export type Taken = MultiTrade & { symbol: string; alloc: number };
export type Shared = { curve: Point[]; taken: Taken[]; missed: number };

/**
 * Shared capital with at most `slots` open positions: replays every stock's trades in time
 * order; a new trade gets an equal share of the free cash, and is missed when all slots are full.
 * Ties on the same day go by symbol. Value moves when trades close (no daily marking).
 */
export function replayShared(stocks: MultiStock[], slots: number): Shared {
  const all = stocks.flatMap((s) => s.trades.map((t) => ({ ...t, symbol: s.symbol })));
  all.sort((a, b) => a.entry_t - b.entry_t || a.symbol.localeCompare(b.symbol));
  let cash = 1;
  const open: Taken[] = [];
  const taken: Taken[] = [];
  const start = Math.min(...stocks.map((s) => s.start_t));
  const curve: Point[] = [{ t: start, v: 1 }];
  let missed = 0;
  const close = (until: number) => {
    open.sort((a, b) => a.exit_t - b.exit_t);
    while (open.length && open[0].exit_t <= until) {
      const t = open.shift()!;
      cash += t.alloc * (1 + Number(t.pnl_pct) / 100);
      curve.push({ t: t.exit_t, v: cash + open.reduce((a, o) => a + o.alloc, 0) });
    }
  };
  for (const t of all) {
    close(t.entry_t - 1); // a slot freed by an exit before this entry can be used
    if (open.length >= slots) {
      missed += 1;
      continue;
    }
    const alloc = cash / (slots - open.length);
    cash -= alloc;
    const pos = { ...t, alloc };
    open.push(pos);
    taken.push(pos);
  }
  close(Infinity);
  return { curve, taken, missed };
}

export type CurveStats = { returnPct: number; cagrPct: number; maxDrawdownPct: number; years: number };

export function curveStats(curve: Point[]): CurveStats {
  if (curve.length < 2) return { returnPct: 0, cagrPct: 0, maxDrawdownPct: 0, years: 0 };
  const first = curve[0];
  const last = curve[curve.length - 1];
  const years = (last.t - first.t) / (365.25 * 86400);
  let peak = -Infinity;
  let dd = 0;
  for (const p of curve) {
    peak = Math.max(peak, p.v);
    dd = Math.max(dd, peak > 0 ? (peak - p.v) / peak : 0);
  }
  const growth = last.v / first.v;
  return {
    returnPct: (growth - 1) * 100,
    cagrPct: years > 0 && growth > 0 ? (growth ** (1 / years) - 1) * 100 : 0,
    maxDrawdownPct: dd * 100,
    years,
  };
}

export type StockStats = { profitable: number; beatBuyHold: number; withBuyHold: number; medianReturn: number; trades: number; wins: number };

export function stockStats(stocks: MultiStock[]): StockStats {
  const rets = stocks.map((s) => Number(s.row.return_pct)).sort((a, b) => a - b);
  const mid = rets.length ? (rets.length % 2 ? rets[(rets.length - 1) / 2] : (rets[rets.length / 2 - 1] + rets[rets.length / 2]) / 2) : 0;
  const bh = stocks.filter((s) => s.buy_hold_pct !== null);
  return {
    profitable: rets.filter((r) => r > 0).length,
    beatBuyHold: bh.filter((s) => Number(s.row.return_pct) > Number(s.buy_hold_pct)).length,
    withBuyHold: bh.length,
    medianReturn: mid,
    trades: stocks.reduce((a, s) => a + s.row.trades, 0),
    wins: stocks.reduce((a, s) => a + s.row.wins, 0),
  };
}

/** Rupees given to each stock's own backtest, so fixed brokerage weighs right. */
export function capitalPerStock(capital: number, mode: Mode, stocks: number, slots: number): number {
  return Math.max(1, Math.floor(capital / Math.max(1, mode === "equal" ? stocks : slots)));
}
