// F&O paper wallet history (funds, P&L per day, capital rules, journal) and live calls.

export type FnoFunds = {
  total: string; // ₹10 lakh
  locked: string; // 0: all of the wallet trades
  capital: string; // the part that trades
  equity: string; // capital + net P&L of closed trades
  available: string;
  in_use: string;
};

export type FnoTotals = {
  net: string;
  gross: string;
  charges: string;
  trades: number;
  wins: number;
  win_rate: string | null;
  avg_win: string | null;
  avg_loss: string | null;
  best_day: string | null;
  worst_day: string | null;
  green_days: number;
  red_days: number;
  first_day: string | null;
};

export type FnoDay = { day: string; net: string; trades: number; wins: number };

export type FnoRules = {
  blocked: string | null;
  risk_pct: string;
  risk_rs: string;
  day_pnl: string;
  week_pnl: string;
  month_pnl: string;
  day_limit: string;
  week_limit: string;
  month_limit: string;
  stops_in_a_row: number;
  stops_block: boolean; // blocked by the stop-losses alone: the user may go on
  keep_trading: boolean; // your switch
  peak: string;
};

export type FnoSummary = { funds: FnoFunds; totals: FnoTotals; days: FnoDay[]; rules: FnoRules; today: string };

export type FnoNote = { why: string; review: string };

export type FnoTrip = {
  order_id: number;
  symbol: string;
  opt: "CE" | "PE";
  strike: string;
  expiry: string;
  product: "MIS" | "NRML";
  direction: "long" | "short";
  qty: number;
  lots: number;
  opened_ts: number;
  closed_ts: number | null;
  avg_entry: string;
  avg_exit: string | null;
  closed_by: string | null;
  gross: string;
  charges: string;
  net: string;
  call: string | null;
  note: FnoNote | null;
};

/** The user's own paper trade of a call or signal; `exit` is null while they hold it. */
export type FnoTrade = {
  ts: number;
  price: string;
  qty: number;
  auto: boolean; // bought by the auto switch
  exit: string | null; // average sell price, once closed
  exit_ts: number | null;
  closed_by: string | null; // a CLOSED_BY key
  charges: string | null;
  net: string | null; // after charges
};

export type FnoCall = {
  id: number;
  day: string;
  strategy: string;
  strategy_name: string;
  side: "CE" | "PE";
  symbol: string;
  label: string;
  strike: string;
  expiry: string;
  reason: string;
  at_ts: number;
  valid_till: number;
  spot: string;
  stop_level: string;
  target_level: string;
  entry: string;
  max_entry: string;
  stop: string;
  target: string;
  status: "OPEN" | "TARGET" | "STOP" | "CLOSE";
  exit_ts: number | null;
  exit_spot: string | null;
  exit_price: string | null;
  r: string | null;
  test: boolean;
  mine: { lots: number; skip: string; order_id: number | null; auto?: boolean; auto_note?: string; trade?: FnoTrade | null } | null;
  would?: string | null; // closed call: P&L before charges had your lots been bought
  token?: string;
  lot_size?: number;
  small?: string | null; // closed: P&L before charges at `small_lots`
  testing?: boolean; // false: only in the wallet, its strategies are off in Testing
};

/** Why a strategy gave a watch signal, with its leaderboard tier. */
export type WatchWhy = { key: string; name: string; tier: string; reason: string };

/** A straddle (SD) or strangle (SG): the put beside the signal's own `token`, and the numbers
 * of its exit. Every price on the signal is both options added up. */
export type FnoPair = { token2: string; peak: string; stop_pct: string; arm_pct: string; give_pct: string; order2_id: number | null };
export type WatchSide = "CE" | "PE" | "SD" | "SG";

/** A signal from any strategy at a 5-minute close: in the app only, today only. */
export type FnoWatch = {
  id: number;
  at_ts: number;
  side: WatchSide;
  skipped: boolean; // against the day's trend
  call_id: number | null; // the same signal made a call
  strategies: WatchWhy[];
  valid_till: number;
  spot: string;
  stop_level: string;
  target_level: string;
  label: string;
  entry: string | null;
  max_entry: string | null;
  stop: string | null;
  target: string | null;
  mine: { lots: number; skip: string; order_id: number | null; auto?: boolean; auto_note?: string; trade?: FnoTrade | null };
  token?: string | null;
  lot_size?: number | null;
  status?: FnoCall["status"]; // as if bought at `entry`
  exit_ts?: number | null;
  exit_price?: string | null;
  r?: string | null;
  small?: string | null; // closed: P&L before charges at `small_lots`
  testing?: boolean; // as on a call
  pair?: FnoPair | null;
};

export type FnoCalls = {
  calls: FnoCall[];
  watch?: FnoWatch[]; // today's, newest first
  score: { calls: number; wins: number; avg_r: string | null; total_r: string };
  switches: { key: string; name: string; alerts: boolean }[];
  paused: boolean;
  shadow: boolean;
  owner: boolean;
  today: string;
  server_ts: number;
  auto?: string[]; // your strategies on auto paper trade
  small_lots?: number; // every card's result is shown at this many lots
  testing?: number; // how many strategies are on in Testing
};

export const CALL_STATUS: Record<FnoCall["status"], string> = {
  OPEN: "Open",
  TARGET: "Target hit",
  STOP: "SL hit",
  CLOSE: "Closed 15:15",
};

/** Auto paper trade: the switches shown before "Show all" opens (the Telegram-on strategies,
 * plus any the user has on). */
export function autoShown(d: FnoCalls): FnoCalls["switches"] {
  const auto = new Set(d.auto ?? []);
  return d.switches.filter((s) => s.alerts || auto.has(s.key));
}

export const CLOSED_BY: Record<string, string> = {
  TARGET: "Target",
  STOP: "Stop loss",
  EXIT: "Exit",
  SQUAREOFF: "Square-off 15:15",
  SETTLE: "Expiry",
  ENTRY: "Opposite order",
};

// ---------- heatmap ----------

export type Cell = { day: string; net: number | null; trades: number; wins: number; level: number; future: boolean };

const DAY_MS = 86_400_000;

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Colour step for a day's P&L: 0 = no trades, 1..4 green (profit), -1..-4 red (loss),
 * scaled by the biggest day, so the biggest profit is the darkest green and the biggest loss
 * the darkest red. */
export function level(net: number | null, biggest: number): number {
  if (net === null || net === 0 || biggest <= 0) return 0;
  const step = Math.min(4, Math.max(1, Math.ceil((Math.abs(net) / biggest) * 4)));
  return net > 0 ? step : -step;
}

/** GitHub-style grid: one column per week (Mon-Fri rows), from the week of `from` to the
 * week of `today`; weekends are left out (no trading). */
export function heatmap(days: FnoDay[], from: string, today: string): Cell[][] {
  const by = new Map(days.map((d) => [d.day, d]));
  const biggest = Math.max(0, ...days.map((d) => Math.abs(Number(d.net))));
  const start = new Date(`${from}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7)); // back to Monday
  const end = new Date(`${today}T00:00:00Z`);
  const weeks: Cell[][] = [];
  for (let w = start.getTime(); w <= end.getTime(); w += 7 * DAY_MS) {
    const col: Cell[] = [];
    for (let i = 0; i < 5; i++) {
      const day = iso(new Date(w + i * DAY_MS));
      const d = by.get(day);
      const net = d ? Number(d.net) : null;
      col.push({ day, net, trades: d?.trades ?? 0, wins: d?.wins ?? 0, level: level(net, biggest), future: day > today });
    }
    weeks.push(col);
  }
  return weeks;
}

/** Month labels over the week columns: the month's short name on its first week. */
export function monthLabels(weeks: Cell[][]): (string | null)[] {
  let last = "";
  return weeks.map((col) => {
    const m = new Date(`${col[0].day}T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });
    if (m === last) return null;
    last = m;
    return m;
  });
}

/** Share of a loss limit used (0-100). */
export function limitUsed(pnl: string, limit: string): number {
  const loss = -Number(pnl);
  const lim = Number(limit);
  if (loss <= 0 || lim <= 0) return 0;
  return Math.min(100, Math.round((loss / lim) * 100));
}

/** The paper wallet: all ₹10 lakh trades. */
export const TRADING_CAPITAL = 1000000;

export type HeatRange = "1m" | "3m" | "6m" | "1y" | "custom";
export const HEAT_RANGES: [HeatRange, string][] = [
  ["1m", "1 month"],
  ["3m", "3 months"],
  ["6m", "6 months"],
  ["1y", "1 year"],
  ["custom", "Custom dates"],
];
const RANGE_DAYS: Record<Exclude<HeatRange, "custom">, number> = { "1m": 30, "3m": 91, "6m": 182, "1y": 364 };

/** First day shown for a heatmap range ending today ("YYYY-MM-DD"). */
export function rangeStart(range: Exclude<HeatRange, "custom">, today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - RANGE_DAYS[range]);
  return d.toISOString().slice(0, 10);
}

/** Days inside [from, to], with the green / red count. */
export function inRange(days: FnoDay[], from: string, to: string): { days: FnoDay[]; green: number; red: number } {
  const list = days.filter((d) => d.day >= from && d.day <= to);
  return { days: list, green: list.filter((d) => Number(d.net) > 0).length, red: list.filter((d) => Number(d.net) < 0).length };
}

/** Money put into a trade: premium paid (long) or received (short) = price x quantity. */
export function capitalUsed(avg: string | number | null, qty: number): number {
  if (avg === null) return 0;
  return Math.round(Number(avg) * Math.abs(qty) * 100) / 100;
}

/** Share of the trading capital, in %, one decimal. */
export function capitalPct(used: number, capital: string | number): number {
  const c = Number(capital);
  return c > 0 ? Math.round((used / c) * 1000) / 10 : 0;
}

/** One call or watch signal of an earlier day (Calls page history). */
export type FnoHistoryItem = {
  kind: "call" | "watch";
  id: number;
  day: string;
  at_ts: number;
  side: WatchSide;
  label: string;
  strategies: WatchWhy[];
  entry: string;
  stop: string | null;
  target: string | null;
  lot_size: number;
  status: FnoCall["status"];
  exit_ts: number | null;
  exit_price: string | null;
  r: string | null;
  small: string | null; // P&L before charges at the small lot size
  test?: boolean;
  trade?: FnoTrade | null;
  pair?: FnoPair | null;
};
export type FnoHistory = { start: string; end: string; items: FnoHistoryItem[] };

/** The history's ranges (the paper heatmap's, with "30 days" for the first). */
export const CALL_RANGES: [HeatRange, string][] = HEAT_RANGES.map(([k, l]) => [k, k === "1m" ? "30 days" : l]);
