/** The 4 ways a pattern is traded (A1 / A2 / B1 / B2): one approach's view of a Lab run, and
 * each approach's combined record for the comparison cards. Pure. */

import { confirmView } from "@/lib/patterns/confirm";
import type { ApproachCode, ApproachInfo, PatternResult, PatternRun, PatternStat } from "@/lib/patterns/types";

export const APPROACH_CODES: ApproachCode[] = ["A1", "A2", "B1", "B2"];
export const DEFAULT_APPROACH: ApproachCode = "B1";
export const APPROACH_COLOR: Record<ApproachCode, string> = { A1: "#60a5fa", A2: "#a78bfa", B1: "#22d3ee", B2: "#f472b6" };
/** Below this many closed trades a record is mostly luck. */
export const FEW_TRADES = 8;

/** Until the run answers; the API sends the same words from backend/analytics/patterns/rules.py. */
export const APPROACH_INFO: ApproachInfo[] = [
  { code: "A1", name: "Open + Target", how: "Buy at the next day's open. Sell at the target or the SL.", alerts: false },
  { code: "A2", name: "Open + Trailing", how: "Buy at the next day's open. No target: the SL moves up behind the price.", alerts: false },
  { code: "B1", name: "Breakout + Target", how: "Buy only when the price crosses the pattern's high (within 2 days). Sell at the target or the SL.", alerts: true },
  { code: "B2", name: "Breakout + Trailing", how: "Buy only when the price crosses the pattern's high (within 2 days). No target: the SL moves up behind the price.", alerts: false },
];

export function readApproach(raw: string | null): ApproachCode {
  return APPROACH_CODES.includes(raw as ApproachCode) ? (raw as ApproachCode) : DEFAULT_APPROACH;
}

/** The run as seen through one approach: each appearance carries that approach's trade. */
export function pickApproach(run: PatternRun, code: ApproachCode): PatternResult {
  const { symbol, name, as_of, years, candles, today, rule, min_target_r, limits, occurrences, stats } = run;
  return {
    symbol,
    name,
    as_of,
    years,
    candles,
    today,
    rule,
    min_target_r,
    limits,
    stats: stats[code] ?? [],
    occurrences: occurrences.map(({ by, ...o }) => {
      const h = by[code];
      return { ...o, trade: h?.trade ?? null, skipped: h?.skipped ?? null, target_gap: h?.target_gap ?? null };
    }),
  };
}

export type ApproachRecord = {
  trades: number; // closed
  wins: number;
  open: number;
  winRate: number | null;
  avg: number | null; // profit per closed trade, % after charges
  avgWin: number | null;
  avgLoss: number | null;
  profitFactor: number | null;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Several patterns' records added up (averages weighted by their trades). */
export function combine(stats: PatternStat[]): ApproachRecord {
  let trades = 0;
  let wins = 0;
  let open = 0;
  let sum = 0;
  let gains = 0;
  let losses = 0;
  for (const s of stats) {
    trades += s.trades;
    wins += s.wins;
    open += s.open;
    sum += (s.avg_ret ?? 0) * s.trades;
    gains += (s.avg_win ?? 0) * s.wins;
    losses += (s.avg_loss ?? 0) * s.losses;
  }
  const lost = trades - wins;
  return {
    trades,
    wins,
    open,
    winRate: trades ? Math.round((wins / trades) * 1000) / 10 : null,
    avg: trades ? r2(sum / trades) : null,
    avgWin: wins ? r2(gains / wins) : null,
    avgLoss: lost ? r2(losses / lost) : null,
    profitFactor: losses < 0 ? r2(gains / -losses) : null,
  };
}

/** Each approach's record for the focused pattern (or all patterns), counting only appearances
 * with at least `minConf` confirmations. */
export function compare(run: PatternRun, focus: string | null, minConf: number): Record<ApproachCode, ApproachRecord> {
  const out = {} as Record<ApproachCode, ApproachRecord>;
  for (const code of APPROACH_CODES) {
    const view = confirmView(pickApproach(run, code), minConf);
    out[code] = combine(focus ? view.stats.filter((s) => s.pattern === focus) : view.stats);
  }
  return out;
}

/** The approach with the best profit per trade among those with enough trades (none: null). */
export function leader(rec: Record<ApproachCode, ApproachRecord>): ApproachCode | null {
  let best: ApproachCode | null = null;
  for (const code of APPROACH_CODES) {
    const r = rec[code];
    if (r.trades < FEW_TRADES || r.avg === null) continue;
    if (best === null || r.avg > (rec[best].avg ?? -Infinity)) best = code;
  }
  return best;
}
