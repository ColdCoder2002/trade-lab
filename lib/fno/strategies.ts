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

/** One test year in rupees after charges. */
export type BtYear = {
  trades: number;
  wins: number;
  pnl: string;
  avg_win: string;
  avg_loss: string; // negative
  avg_used: string; // premium paid per trade
  worst_fall: string;
  by_trend: Record<string, { trades: number; wins: number; pnl: string }>; // DAY_TYPES with a trade
};

export type StrategyCard = {
  key: string;
  name: string;
  idea: string;
  status: "ok" | "outdated" | "not_run";
  alerts: boolean; // Telegram, set by the owner
  testing: boolean; // yours: its signals are listed on the Calls page
  auto: boolean; // yours: bought in your paper wallet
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
  years: Record<string, BtYear>; // test years with a trade: "2025", "2026", ...
  tier?: Tier; // leaderboard: how far it can be trusted
  group?: string; // Breakouts | Trend | Reversal | Patterns | Straddle
  pair?: boolean; // straddle / strangle: tested only on real option prices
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

export const FILTERS = ["All", "Alert or buy on", "Passed", "Close miss"] as const;
export type Filter = (typeof FILTERS)[number];

export const TYPES = ["All types", "Breakouts", "Trend", "Reversal", "Patterns", "Straddle"] as const;
export type StrategyType = (typeof TYPES)[number];

export type SortKey = "avg" | "win" | "fall" | "trades" | `pnl-${string}`;

/** The newest three test years of all the strategies, oldest first. */
export function testYears(items: StrategyCard[]): string[] {
  return [...new Set(items.flatMap((c) => Object.keys(c.years)))].sort().slice(-3);
}

/** The shown years that ended in a loss: "2025", "2025 and 2026", "2025, 2026 and 2027". */
export function lostYears(c: StrategyCard): string {
  const lost = testYears([c]).filter((y) => Number(c.years[y]!.pnl) < 0);
  return lost.length < 2 ? lost.join("") : `${lost.slice(0, -1).join(", ")} and ${lost.at(-1)}`;
}

export const sorts = (years: string[]): [SortKey, string][] => [
  ["avg", "Best average"],
  ...[...years].reverse().map((y): [SortKey, string] => [`pnl-${y}`, `Profit ${y}`]),
  ["win", "Win rate"],
  ["fall", "Smallest fall"],
  ["trades", "Most trades"],
];

function inFilter(c: StrategyCard, f: Filter): boolean {
  if (f === "Alert or buy on") return c.alerts || c.auto;
  if (f === "Passed") return c.tier === "live" || c.tier === "pass";
  return f === "All" || c.tier === "near";
}

function sortValue(c: StrategyCard, k: SortKey): number {
  const t = c.test;
  if (!t) return -Infinity;
  if (k === "avg") return Number(t.avg_r);
  if (k === "win") return Number(t.win_rate);
  if (k === "fall") return -Number(t.max_dd_r); // in R: the same scale whatever the lots
  if (k === "trades") return t.trades;
  const y = c.years[k.slice(4)];
  return y ? Number(y.pnl) : -Infinity;
}

export type BoardRow = { c: StrategyCard; rank: number | null };

/** Best first by `k`; under 40 test trades or untested go last, unranked (their numbers are
 * luck or missing). */
export function leaderboard(items: StrategyCard[], k: SortKey, f: Filter = "All", type: StrategyType = "All types"): BoardRow[] {
  const unranked = (c: StrategyCard) => c.tier === "few" || c.tier === "untested" || !c.test;
  const rows = items.filter((c) => inFilter(c, f) && (type === "All types" || c.group === type));
  rows.sort((a, b) => Number(unranked(a)) - Number(unranked(b)) || sortValue(b, k) - sortValue(a, k));
  let n = 0;
  return rows.map((c) => ({ c, rank: unranked(c) ? null : ++n }));
}

/** Day-type groups in display order. */
export const DAY_TYPES: [string, string][] = [
  ["with", "With the trend"],
  ["against", "Against the trend"],
  ["range", "Range day"],
  ["forming", "Before 09:30"],
];

export type PassCheck = { label: string; ok: boolean; value: string; need: string };

export type BtTrade = {
  day: string;
  side: "CE" | "PE";
  strike: number;
  strike2?: number; // a straddle / strangle's put (`strike` is its call); 0 = a single option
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

export type CallView = SimCall & { done: boolean };

/** Replay: only calls made by the simulated time, and an outcome only once it happened. */
export function revealed(calls: SimCall[], ts: number): CallView[] {
  return calls
    .filter((c) => c.entry_ts <= ts)
    .map((c) => ({ ...c, done: c.exit_ts <= ts }));
}

/** Trades of a year or month, their winners and net P&L after charges. */
export type Period = { key: string; trades: BtTrade[]; won: number; pnl: number };

/** Trades grouped by "YYYY" (n = 4) or "YYYY-MM" (n = 7), oldest first. */
export function periods(trades: BtTrade[], n: 4 | 7): Period[] {
  const by = new Map<string, Period>();
  for (const t of trades) {
    const key = t.day.slice(0, n);
    const p = by.get(key) ?? { key, trades: [], won: 0, pnl: 0 };
    p.trades.push(t);
    p.won += Number(t.pnl) > 0 ? 1 : 0;
    p.pnl += Number(t.pnl);
    by.set(key, p);
  }
  return [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** A check's value for display: "Rs 1234.5" becomes "+₹1,234.50". */
export function checkValue(v: string): string {
  if (!v.startsWith("Rs ")) return v;
  const n = Number(v.slice(3));
  const abs = Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  return `${n < 0 ? "-" : "+"}₹${abs}`;
}

/** What a check asks for: ">= 40" becomes "at least 40". */
export function checkNeed(need: string): string {
  if (need === "> 0") return "a profit";
  return need.replace(">=", "at least").replace("<=", "at most");
}

/** "+₹1.15L" / "−₹11.6k", for tight places. */
export function shortMoney(v: number): string {
  const a = Math.abs(v);
  const n = a >= 1e5 ? `${(a / 1e5).toFixed(2)}L` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : `${Math.round(a)}`;
  return `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${n}`;
}

/** "26000", or both strikes of a strangle: "26100/25900". */
export const strikeOf = (t: BtTrade): string => (t.strike2 && t.strike2 !== t.strike ? `${t.strike}/${t.strike2}` : `${t.strike}`);
export const PAIR_SIZE = "Expiry days with real option prices only, from 3 Dec 2026. 2 lots per trade.";

/** The size of the tested trades (the engine's own rule). */
export const TEST_SIZE = "2021 to 2026: ₹5 lakh capital, 1% risk per trade. From 1 Jan 2027: 2 lots per trade.";
export const yearSize = (year: string): string => (Number(year) >= 2027 ? "2 lots per trade" : "₹5 lakh capital, 1% risk per trade");
