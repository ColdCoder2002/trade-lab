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
};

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

/** The verdict shown on a card. */
export function verdict(c: StrategyCard): {
  label: string;
  tone: "pass" | "fail" | "idle";
} {
  if (c.status === "not_run") return { label: "Not tested yet", tone: "idle" };
  if (c.status === "outdated") return { label: "Rule changed, test again", tone: "idle" };
  return c.passed ? { label: "PASS", tone: "pass" } : { label: "FAIL", tone: "fail" };
}
