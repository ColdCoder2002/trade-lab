// F&O strategy report cards (from the backtest job) and the simulator's Replay calls.

export type BtSummary = {
  trades: number;
  wins: number;
  win_rate: string;
  avg_r: string;
  profit_factor: string | null;
  pnl: string;
  charges: string;
  max_dd_r: string;
};

export type StrategyCard = {
  key: string;
  name: string;
  idea: string;
  status: "ok" | "outdated" | "not_run";
  alerts: boolean; // false = watch only, never sent live
  ran_at: string | null;
  days: number;
  first_day: string | null;
  last_day: string | null;
  passed: boolean;
  reasons: string[];
  train: BtSummary | null;
  test: BtSummary | null;
  skipped: Record<string, number>;
  checks: PassCheck[];
  curve: number[]; // running R total, thinned
  split: number | null; // curve index where the test years start
  by_trend?: Record<string, TrendPart>; // with / against the day's trend, range day, before 09:30
  tier?: Tier; // leaderboard: how far it can be trusted
  group?: string; // Breakouts | Trend | Reversal | Patterns
};

/** live = Telegram on; pass = passed; near = made money in the test years, misses 1-2 rules;
 * few = under 40 test trades (luck); fail; untested = no current backtest. */
export type Tier = "live" | "pass" | "near" | "few" | "fail" | "untested";

export const TIER_LABEL: Record<Tier, string> = {
  live: "Live",
  pass: "Passed",
  near: "Close miss",
  few: "Few trades",
  fail: "Fail",
  untested: "Not tested",
};

/** Dot / chip colour class of a tier. */
export function tierTone(t: string): "up" | "am" | "z" {
  return t === "live" || t === "pass" ? "up" : t === "near" ? "am" : "z";
}

export type RankKey = "avg" | "pf" | "win" | "dd" | "pnl" | "trades" | "train";

export const RANK_BY: [RankKey, string][] = [
  ["avg", "Test average R"],
  ["pf", "Profit factor"],
  ["win", "Win rate"],
  ["dd", "Smallest drawdown"],
  ["pnl", "Test P&L"],
  ["trades", "Test trades"],
  ["train", "Train average R"],
];

export const BOARD_FILTERS = ["All", "Passed", "Close misses", "Breakouts", "Trend", "Reversal", "Patterns"] as const;
export type BoardFilter = (typeof BOARD_FILTERS)[number];

export function inFilter(c: StrategyCard, f: BoardFilter): boolean {
  if (f === "All") return true;
  if (f === "Passed") return c.tier === "live" || c.tier === "pass";
  if (f === "Close misses") return c.tier === "near";
  return c.group === f;
}

function rankValue(c: StrategyCard, k: RankKey): number {
  const t = c.test;
  if (!t) return -Infinity;
  switch (k) {
    case "avg":
      return Number(t.avg_r);
    case "pf":
      return t.profit_factor === null ? Infinity : Number(t.profit_factor);
    case "win":
      return Number(t.win_rate);
    case "dd":
      return -Number(t.max_dd_r);
    case "pnl":
      return Number(t.pnl);
    case "trades":
      return t.trades;
    case "train":
      return c.train ? Number(c.train.avg_r) : -Infinity;
  }
}

export type BoardRow = { c: StrategyCard; rank: number | null };

/** The leaderboard: best first by `k`; under 40 test trades or untested go last, unranked
 * (their numbers are luck or missing). */
export function leaderboard(items: StrategyCard[], k: RankKey, f: BoardFilter = "All"): BoardRow[] {
  const unranked = (c: StrategyCard) => c.tier === "few" || c.tier === "untested" || !c.test;
  const rows = items.filter((c) => inFilter(c, f));
  rows.sort((a, b) => Number(unranked(a)) - Number(unranked(b)) || rankValue(b, k) - rankValue(a, k));
  let n = 0;
  return rows.map((c) => ({ c, rank: unranked(c) ? null : ++n }));
}

/** The trades of one day-type group, judged by the same pass rule. */
export type TrendPart = { train: BtSummary; test: BtSummary; passed: boolean; reasons: string[] };

/** Day-type groups in display order. */
export const DAY_TYPES: [string, string][] = [
  ["with", "With the trend"],
  ["against", "Against the trend"],
  ["range", "Range day"],
  ["forming", "Before 09:30"],
];

export type DayTypeRow = { key: string; label: string; part: TrendPart | null; empty: boolean };

/** One row per day-type group; `empty` when it has no trades in either period. */
export function dayTypeRows(c: StrategyCard): DayTypeRow[] {
  return DAY_TYPES.map(([key, label]) => {
    const part = c.by_trend?.[key] ?? null;
    return { key, label, part, empty: !part || part.train.trades + part.test.trades === 0 };
  });
}

export type PassCheck = { label: string; ok: boolean; value: string; need: string };

export type BtTrade = {
  day: string;
  side: "CE" | "PE";
  strike: number;
  reason: string;
  stop: string;
  target: string;
  entry_ts: number;
  entry: string;
  exit_ts: number;
  exit: string;
  exit_kind: "STOP" | "TARGET" | "CLOSE";
  lots: number;
  qty: number;
  risk: string;
  charges: string;
  pnl: string;
  r: string;
  expiry_day: boolean;
  source: string;
};

export type SimCall = BtTrade & { strategy: string; name: string };

/** "+1.92R" / "-1.05R". */
export function fmtR(r: string | number): string {
  const n = Number(r);
  return `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(2)}R`;
}

export const EXIT_LABEL: Record<BtTrade["exit_kind"], string> = {
  TARGET: "Target hit",
  STOP: "Stop loss hit",
  CLOSE: "Closed at 15:15",
};

const SKIP_LABEL: Record<string, string> = {
  too_risky: "one lot risked more than 1.5%",
  no_cash: "not enough cash for one lot",
  bad_levels: "stop / target on the wrong side at entry",
  no_option: "no ATM option that day",
  no_risk: "no risk to measure",
  counter_trend: "against the day's trend",
};

export function skipLabel(key: string): string {
  return SKIP_LABEL[key] ?? key;
}

export type CallView = SimCall & { done: boolean };

/** Replay: only calls made by the simulated time, and an outcome only once it happened. */
export function revealed(calls: SimCall[], ts: number): CallView[] {
  return calls
    .filter((c) => c.entry_ts <= ts)
    .map((c) => ({ ...c, done: c.exit_ts <= ts }));
}

/** Years present in the trades, newest first. */
export function years(trades: BtTrade[]): string[] {
  return [...new Set(trades.map((t) => t.day.slice(0, 4)))].sort().reverse();
}

/** Net P&L (after charges) of each year's trades, in rupees. */
export function yearPnl(trades: BtTrade[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of trades) {
    const y = t.day.slice(0, 4);
    out[y] = (out[y] ?? 0) + Number(t.pnl);
  }
  return out;
}


/** A check's value for display: "Rs 1234.5" becomes "+₹1,234.50". */
export function checkValue(v: string): string {
  if (!v.startsWith("Rs ")) return v;
  const n = Number(v.slice(3));
  const abs = Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  return `${n < 0 ? "-" : "+"}₹${abs}`;
}

/** SVG path points for the R curve in a w x h box (y grows down), and the zero line's y. */
export function curvePath(curve: number[], w: number, h: number, pad = 4): { d: string; zero: number; xs: number[] } {
  if (curve.length < 2) return { d: "", zero: h / 2, xs: [] };
  const lo = Math.min(0, ...curve);
  const hi = Math.max(0, ...curve);
  const span = hi - lo || 1;
  const y = (v: number) => pad + (h - 2 * pad) * (1 - (v - lo) / span);
  const xs = curve.map((_, i) => (i / (curve.length - 1)) * w);
  const d = curve.map((v, i) => `${i ? "L" : "M"}${xs[i]!.toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return { d, zero: y(0), xs };
}
