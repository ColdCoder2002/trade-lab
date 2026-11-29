/** Journal → Candlestick: shapes of /api/journal/patterns and the maths of its cards (one
 * approach's summary, the 6-month test's progress). Pure. */

import type { ApproachCode, ApproachInfo } from "@/lib/patterns/types";

export type JStatus = "waiting" | "running" | "target" | "stop" | "trail" | "time" | "not_bought" | "skipped";

export type JTrade = {
  code: ApproachCode;
  status: JStatus;
  skip: string | null;
  qty: number | null;
  entry_day: string | null;
  entry: number | null;
  stop: number | null;
  cur_stop: number | null;
  target: number | null;
  exit_day: string | null;
  exit: number | null;
  last: number | null;
  gross: number | null;
  cost: number | null;
  net: number | null;
  net_rs: number | null;
  today_rs: number | null;
  high: number | null;
  low: number | null;
  days: number | null;
  exit_by: string | null;
};

export type JSignal = {
  id: number;
  symbol: string;
  name: string;
  pattern: string;
  pattern_name: string;
  formed: string;
  rank: number;
  edge_avg: number;
  edge_trades: number;
  edge_win: number;
  checks: { n: number; ok: (boolean | null)[] } | null;
  buy_above: number | null;
  buy_until: string;
  trades: Partial<Record<ApproachCode, JTrade>>;
};

export type PatternJournal = { updated: string | null; started: string | null; approaches: ApproachInfo[]; signals: JSignal[] };
export type JDay = { day: string; close: number; day_rs: number; total_rs: number; stop: number | null };

/** One Mon-Fri week of one approach (GET /api/journal/patterns/week). Day P&L and running
 * amounts are before charges; closed trades after. */
export type JWeek = {
  code: ApproachCode;
  start: string;
  end: string;
  prev: string;
  next: string | null;
  new: number;
  bought: number;
  not_bought: number;
  closed: { symbol: string; pattern: string; pattern_name: string; status: JStatus; net_rs: number; net_pct: number; days: number }[];
  running: { symbol: string; net_rs: number }[];
  booked: number;
  open_rs: number;
  won: number;
  per_trade: number | null;
  days: { day: string; pnl: number }[];
  ways: Partial<Record<ApproachCode, number | null>>;
};

export const CLOSED: JStatus[] = ["target", "stop", "trail", "time"];
export const FINAL: JStatus[] = [...CLOSED, "not_bought", "skipped"];
export const TEST_DAYS = 180;
export const TEST_TRADES = 40;

export type Row = { s: JSignal; t: JTrade };

/** One approach's trades, split the way the tabs show them (newest first). */
export function rowsFor(signals: JSignal[], code: ApproachCode): { running: Row[]; waiting: Row[]; closed: Row[] } {
  const out = { running: [] as Row[], waiting: [] as Row[], closed: [] as Row[] };
  for (const s of signals) {
    const t = s.trades[code];
    if (!t) continue;
    if (t.status === "running") out.running.push({ s, t });
    else if (t.status === "waiting") out.waiting.push({ s, t });
    else out.closed.push({ s, t });
  }
  const by = (a: Row, b: Row) => (b.t.exit_day ?? b.s.formed).localeCompare(a.t.exit_day ?? a.s.formed);
  out.closed.sort(by);
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export type Summary = {
  booked: number; // ₹ of closed trades after charges
  running: number; // ₹ of running trades after charges (as if sold at the latest close)
  total: number;
  today: number; // ₹ on the latest candle, running trades
  runningN: number;
  closedN: number;
  won: number;
  winRate: number | null;
  perTrade: number | null; // % after charges, closed trades
  avgWin: number | null;
  avgLoss: number | null;
  best: { symbol: string; net: number } | null;
  worst: { symbol: string; net: number } | null;
  avgDays: number | null;
  charges: number; // ₹ paid on closed and running trades
  curve: { day: string; value: number }[]; // booked profit by exit day, then today's total
};

export function summary(signals: JSignal[], code: ApproachCode): Summary {
  const { running, closed } = rowsFor(signals, code);
  const done = closed.filter((r) => CLOSED.includes(r.t.status));
  const nets = done.map((r) => r.t.net ?? 0);
  const wins = nets.filter((v) => v > 0);
  const losses = nets.filter((v) => v <= 0);
  const booked = sum(done.map((r) => r.t.net_rs ?? 0));
  const run = sum(running.map((r) => r.t.net_rs ?? 0));
  const pick = (better: (a: number, b: number) => boolean) =>
    done.reduce<{ symbol: string; net: number } | null>((m, r) => (r.t.net !== null && (m === null || better(r.t.net, m.net)) ? { symbol: r.s.symbol, net: r.t.net } : m), null);
  const charge = (t: JTrade) => ((t.qty ?? 0) * (t.entry ?? 0) * (t.cost ?? 0)) / 100;
  let acc = 0;
  const curve = [...done]
    .sort((a, b) => (a.t.exit_day ?? "").localeCompare(b.t.exit_day ?? ""))
    .map((r) => {
      acc += r.t.net_rs ?? 0;
      return { day: r.t.exit_day ?? "", value: r2(acc) };
    });
  return {
    booked: r2(booked),
    running: r2(run),
    total: r2(booked + run),
    today: r2(sum(running.map((r) => r.t.today_rs ?? 0))),
    runningN: running.length,
    closedN: done.length,
    won: wins.length,
    winRate: done.length ? Math.round((wins.length / done.length) * 100) : null,
    perTrade: done.length ? r2(sum(nets) / done.length) : null,
    avgWin: wins.length ? r2(sum(wins) / wins.length) : null,
    avgLoss: losses.length ? r2(sum(losses) / losses.length) : null,
    best: pick((a, b) => a > b),
    worst: pick((a, b) => a < b),
    avgDays: done.length ? Math.round((sum(done.map((r) => r.t.days ?? 0)) / done.length) * 10) / 10 : null,
    charges: r2(sum([...done, ...running].map((r) => charge(r.t)))),
    curve: [...curve, { day: "now", value: r2(booked + run) }],
  };
}

const dayMs = 86_400_000;
const utc = (d: string) => new Date(`${d}T00:00:00Z`).getTime(); // calendar days, no time zone
const istDay = (t: Date) => t.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Where the 6-month test stands: day N of 180 since the first signal, and when it ends. */
export function progress(started: string | null, today: Date): { day: number; endsOn: string | null } {
  if (!started) return { day: 0, endsOn: null };
  const day = Math.max(1, Math.round((utc(istDay(today)) - utc(started)) / dayMs) + 1);
  const end = new Date(utc(started) + (TEST_DAYS - 1) * dayMs);
  return { day: Math.min(day, TEST_DAYS), endsOn: end.toISOString().slice(0, 10) };
}

/** The approach with the best profit per trade so far (among those with closed trades). */
export function aheadNow(sums: Record<ApproachCode, Summary>): ApproachCode | null {
  let best: ApproachCode | null = null;
  for (const [code, s] of Object.entries(sums) as [ApproachCode, Summary][]) {
    if (s.perTrade === null) continue;
    if (best === null || s.perTrade > (sums[best].perTrade ?? -Infinity)) best = code;
  }
  return best;
}

/** Final only after 180 days and 40 closed trades in every approach. */
export function decided(sums: Record<ApproachCode, Summary>, day: number): boolean {
  return day >= TEST_DAYS && Object.values(sums).every((s) => s.closedN >= TEST_TRADES);
}

/** Where the price sits between the stop (0%) and the target (100%), for the card's bar.
 * Without a target (trailing) the right end is the best high so far. */
export function barSpot(t: JTrade): { entry: number; now: number } | null {
  const lo = t.stop;
  const hi = t.target ?? t.high;
  if (lo === null || hi === null || t.entry === null || hi <= lo) return null;
  const at = (v: number | null) => (v === null ? 0 : Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)));
  return { entry: at(t.entry), now: at(t.last) };
}

export const STATUS_TEXT: Record<JStatus, string> = {
  waiting: "Waiting to buy",
  running: "Running",
  target: "Target hit",
  stop: "SL hit",
  trail: "Trailing SL hit",
  time: "Sold at the time limit",
  not_bought: "Not bought",
  skipped: "Not bought",
};

export const SKIP_TEXT: Record<string, string> = {
  untriggered: "price did not cross the pattern's high in 2 days",
  gap: "opened too far above the pattern's high",
  too_wide: "stop more than 3 ATR away",
  too_close: "target under 1.5R",
  no_room: "opened below the stop",
  no_atr: "not enough history",
};
