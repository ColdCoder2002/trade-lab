// The Calls page's numbers: one shape for calls and watch signals (today and history), money
// used, win rate, the most money used at once, and live target / stop hits.

import { CALL_STATUS, type FnoCall, type FnoCalls, type FnoHistory, type FnoPair, type FnoTrade, type FnoWatch, type WatchSide, type WatchWhy } from "./book";
import { pairFloor, type PairRule } from "./pair";
import type { FnoPaper, FnoPosition } from "./paper";

export const NIFTY_TOKEN = "99926000";
export const VALID_S = 600; // a call can be bought this long

export type CallItem = {
  key: string; // "call-12" / "watch-41" (their ids overlap)
  kind: "call" | "watch";
  id: number;
  day: string;
  ts: number; // the 5-minute close it came at
  name: string; // "NIFTY 25200"
  expiry: string; // "05 Jan"
  side: "CE" | "PE" | "CE + PE"; // the last: a straddle / strangle, prices are both added up
  test: boolean;
  why: WatchWhy[];
  entry: number | null;
  stop: number | null;
  target: number | null;
  lotSize: number;
  status: FnoCall["status"];
  exitTs: number | null;
  exitPrice: number | null;
  trade: FnoTrade | null; // the user's own paper trade
  pair?: { token2: string; entry: number; peak: number; rule: PairRule }; // `entry`: the signal's own
  testing: boolean; // false: its strategies are off in Testing, it is only in the wallet
  own?: { qty: number; auto: boolean; net: number | null; charges: number | null; closedBy: string | null }; // set by walletItems
  live?: {
    token: string | null;
    max: number | null;
    validTill: number;
    stopLevel: number;
    targetLevel: number;
    lots: number; // the user's 1%-risk lots
    skip: string;
    taken: boolean;
    auto: boolean;
    autoNote: string; // why the auto buy did not go through
  };
};

const num = (v: string | null | undefined) => (v == null ? null : Number(v));
const BAR_S = 300;

/** "NIFTY 05 JAN 25200 CE" -> name "NIFTY 25200", expiry "05 Jan"; a pair at two strikes
 * ("... 25300 CE + 25100 PE") -> "NIFTY 25300/25100". */
export function splitLabel(label: string): { name: string; expiry: string } {
  const m = label.match(/^(\S+) (\d{2}) ([A-Z]{3}) (\d+) (?:CE|PE)(?: \+ (\d+) PE)?$/);
  if (!m) return { name: label.replace(/ (CE|PE)$/, ""), expiry: "" };
  const strike = m[5] && m[5] !== m[4] ? `${m[4]}/${m[5]}` : m[4];
  return { name: `${m[1]} ${strike}`, expiry: `${m[2]} ${m[3][0]}${m[3].slice(1).toLowerCase()}` };
}

const sideOf = (s: WatchSide): CallItem["side"] => (s === "CE" || s === "PE" ? s : "CE + PE");

/** A pair's exit, and its stop now: the floor under its best price so far. */
function pairOf(p: FnoPair | null | undefined, entry: string | null, stop: string | null): Pick<CallItem, "pair" | "stop"> {
  if (!p) return { stop: num(stop) };
  const rule = { stop_pct: Number(p.stop_pct), arm_pct: Number(p.arm_pct), give_pct: Number(p.give_pct) };
  return { pair: { token2: p.token2, entry: Number(entry), peak: Number(p.peak), rule }, stop: paise(pairFloor(Number(entry), Number(p.peak), rule)) };
}

/** The same item with the best price seen in this browser (the server's comes every 5 minutes). */
export function withPeak(i: CallItem, price: number | null | undefined): CallItem {
  if (!i.pair || !price || price <= i.pair.peak) return i;
  // the floor follows the signal's own entry, also for a wallet that paid a little more or less
  return { ...i, pair: { ...i.pair, peak: price }, stop: paise(pairFloor(i.pair.entry, price, i.pair.rule)) };
}

export const statusLabel = (i: CallItem): string => (i.pair && i.status === "TARGET" ? "Profit booked" : CALL_STATUS[i.status]);

function fromCall(c: FnoCall, why: WatchWhy[]): CallItem {
  return {
    key: `call-${c.id}`,
    kind: "call",
    id: c.id,
    day: c.day,
    ts: c.at_ts + BAR_S,
    ...splitLabel(c.label),
    side: c.side,
    test: c.test,
    why,
    entry: Number(c.entry),
    stop: Number(c.stop),
    target: Number(c.target),
    lotSize: c.lot_size ?? 0,
    status: c.status,
    exitTs: c.exit_ts,
    exitPrice: num(c.exit_price),
    trade: c.mine?.trade ?? null,
    testing: c.testing ?? true,
    live: {
      token: c.token ?? null,
      max: Number(c.max_entry),
      validTill: c.valid_till,
      stopLevel: Number(c.stop_level),
      targetLevel: Number(c.target_level),
      lots: c.mine?.lots ?? 0,
      skip: c.mine ? c.mine.skip : "not sent to you",
      taken: c.mine?.order_id != null,
      auto: c.mine?.auto ?? false,
      autoNote: c.mine?.auto_note ?? "",
    },
  };
}

function fromWatch(w: FnoWatch, day: string): CallItem {
  return {
    key: `watch-${w.id}`,
    kind: "watch",
    id: w.id,
    day,
    ts: w.at_ts + BAR_S,
    ...splitLabel(w.label),
    side: sideOf(w.side),
    test: false,
    why: w.strategies,
    entry: num(w.entry),
    ...pairOf(w.pair, w.entry, w.stop),
    target: num(w.target),
    lotSize: w.lot_size ?? 0,
    status: w.status ?? "OPEN",
    exitTs: w.exit_ts ?? null,
    exitPrice: num(w.exit_price),
    trade: w.mine.trade ?? null,
    testing: w.testing ?? true,
    live: {
      token: w.token ?? null,
      max: num(w.max_entry),
      validTill: w.valid_till,
      stopLevel: Number(w.stop_level),
      targetLevel: Number(w.target_level),
      lots: w.mine.lots,
      skip: w.mine.skip,
      taken: w.mine.order_id != null,
      auto: w.mine.auto ?? false,
      autoNote: w.mine.auto_note ?? "",
    },
  };
}

const newest = (a: CallItem, b: CallItem) => b.ts - a.ts || (a.kind === b.kind ? 0 : a.kind === "call" ? -1 : 1);

/** Today's calls and watch signals, newest first. A signal that made a call shows on the call;
 * signals against the trend are left out. */
export function todayItems(d: FnoCalls): CallItem[] {
  const watch = d.watch ?? [];
  const out: CallItem[] = [];
  for (const c of d.calls) {
    if (c.day !== d.today) continue;
    const linked = watch.find((w) => w.call_id === c.id);
    out.push(fromCall(c, linked?.strategies ?? [{ key: c.strategy, name: c.strategy_name, tier: "live", reason: c.reason }]));
  }
  for (const w of watch) if (!w.skipped && w.call_id === null) out.push(fromWatch(w, d.today));
  return out.sort(newest);
}

export function historyItems(h: FnoHistory): CallItem[] {
  return h.items
    .map((i): CallItem => ({
      key: `${i.kind}-${i.id}`,
      kind: i.kind,
      id: i.id,
      day: i.day,
      ts: i.at_ts + BAR_S,
      ...splitLabel(i.label),
      side: sideOf(i.side),
      test: i.test ?? false,
      why: i.strategies,
      entry: Number(i.entry),
      ...pairOf(i.pair, i.entry, i.stop),
      target: num(i.target),
      lotSize: i.lot_size,
      status: i.status,
      exitTs: i.exit_ts,
      exitPrice: num(i.exit_price),
      trade: i.trade ?? null,
      testing: true,
    }))
    .sort(newest);
}

const OWN_STATUS: Record<string, FnoCall["status"]> = { TARGET: "TARGET", STOP: "STOP" };

/** The ones the user's paper wallet bought, with its own prices, lots and result after
 * charges. `positions`: the wallet's live stop loss and target (the user can move them). */
export function walletItems(items: CallItem[], positions: FnoPosition[] = []): CallItem[] {
  return items
    .flatMap((i): CallItem[] => {
      const t = i.trade;
      if (!t) return [];
      const p = t.exit === null && !i.pair ? positionsOf(i, positions)?.[0] : undefined;
      return [
        {
          ...i,
          ts: t.ts,
          entry: Number(t.price),
          stop: p ? num(p.stop) : i.stop,
          target: p ? num(p.target) : i.target,
          status: t.exit === null ? "OPEN" : (OWN_STATUS[t.closed_by ?? ""] ?? "CLOSE"),
          exitTs: t.exit_ts,
          exitPrice: num(t.exit),
          own: { qty: t.qty, auto: t.auto, net: num(t.net), charges: num(t.charges), closedBy: t.closed_by },
        },
      ];
    })
    .sort(newest);
}

/** The wallet's position behind the item (a pair has two); null unless all are still held. */
export function positionsOf(i: CallItem, positions: FnoPosition[]): FnoPosition[] | null {
  const held = tokensOf(i).map((t) => positions.find((p) => p.qty > 0 && p.token === t));
  return held.length > 0 && held.every((p) => p !== undefined) ? held : null;
}

/** The option it bought, or a pair's two. */
export const tokensOf = (i: CallItem): string[] => [i.live?.token, i.pair?.token2].filter((t) => t != null);

/** The price now: a pair's is both added up, known once both are. */
export function priceNow(i: CallItem, ltp: (token: string) => number | undefined): number | null {
  const all = tokensOf(i).map(ltp);
  return all.length === 0 || all.some((v) => v === undefined) ? null : paise(all.reduce<number>((a, v) => a + v!, 0));
}

/** The paper wallet's value after charges, and the money in open trades and pending orders. */
export function walletMoney(p: FnoPaper): { now: number; inTrades: number } {
  const w = p.wallet;
  return {
    now: paise(Number(w.opening) - Number(w.locked ?? 0) + Number(w.realized) - Number(w.charges)),
    inTrades: paise(Number(w.premium_held) + Number(w.margin_held) + Number(w.blocked)),
  };
}

export const byDay = (items: CallItem[]): { day: string; items: CallItem[] }[] =>
  [...new Set(items.map((i) => i.day))]
    .sort()
    .reverse()
    .map((day) => ({ day, items: items.filter((i) => i.day === day) }));

// ---------- money ----------

const paise = (v: number) => Math.round(v * 100) / 100;

/** Units bought: the wallet's own, or `lots` lots. */
export const qtyOf = (i: CallItem, lots: number): number => i.own?.qty ?? lots * i.lotSize;

/** Money needed to buy `lots` lots at the entry (or what the wallet paid). */
export const moneyUsed = (i: CallItem, lots: number): number => paise((i.entry ?? 0) * qtyOf(i, lots));

/** P&L before charges of `lots` lots, bought at the entry and sold at the exit; null until then.
 * A wallet trade gives its own result, after charges. */
export function pnlOf(i: CallItem, lots: number): number | null {
  if (i.own) return i.own.net;
  if (i.entry === null || i.exitPrice === null || i.status === "OPEN") return null;
  return paise((i.exitPrice - i.entry) * lots * i.lotSize);
}

/** The most money in use at the same moment, over the days given. An exit frees its money
 * before an entry of the same second takes any. */
export function mostAtOnce(items: CallItem[], lots: number): number {
  let most = 0;
  for (const { items: list } of byDay(items)) {
    const events: [number, number][] = [];
    for (const i of list) {
      if (i.entry === null) continue;
      const m = moneyUsed(i, lots);
      events.push([i.ts, m]);
      if (i.exitTs !== null) events.push([i.exitTs, -m]);
    }
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let now = 0;
    for (const [, m] of events) {
      now += m;
      most = Math.max(most, now);
    }
  }
  return paise(most);
}

export type Summary = {
  closed: number;
  won: number;
  lost: number;
  winRate: number; // %
  pnl: number;
  avgProfit: number | null;
  avgLoss: number | null;
  avgMoney: number; // per trade, running ones too
  most: number; // money used at once
};

export function summary(items: CallItem[], lots: number): Summary {
  const priced = items.filter((i) => i.entry !== null);
  const done = priced.map((i) => pnlOf(i, lots)).filter((v) => v !== null);
  const wins = done.filter((v) => v > 0);
  const losses = done.filter((v) => v < 0);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const avg = (xs: number[]) => (xs.length ? paise(sum(xs) / xs.length) : null);
  const decided = wins.length + losses.length;
  return {
    closed: done.length,
    won: wins.length,
    lost: losses.length,
    winRate: decided ? Math.round((wins.length * 100) / decided) : 0,
    pnl: paise(sum(done)),
    avgProfit: avg(wins),
    avgLoss: avg(losses),
    avgMoney: avg(priced.map((i) => moneyUsed(i, lots))) ?? 0,
    most: mostAtOnce(items, lots),
  };
}

/** Where `price` sits between two prices, 0 to 100. */
export function onTrack(low: number | null, high: number | null, price: number): number {
  if (low === null || high === null || high <= low) return 0;
  return Math.max(0, Math.min(100, ((price - low) / (high - low)) * 100));
}

export type Mark = { name: string; price: number | null; money: boolean };

/** The running card's line, left to right. A pair has no target: until its stop loss starts to
 * follow, the right end is where that begins; after it, the best price so far. */
export function track(i: CallItem, bought = false): [Mark, Mark, Mark] {
  const entry: Mark = { name: bought ? "You bought at" : "Entry", price: i.entry, money: false };
  const stop: Mark = { name: "Stop loss", price: i.stop, money: true };
  if (!i.pair) return [stop, entry, { name: "Target", price: i.target, money: true }];
  const from = paise((i.pair.entry * (100 + i.pair.rule.arm_pct)) / 100);
  if (i.pair.peak < from) return [stop, entry, { name: "Stop starts to follow", price: from, money: true }];
  return [entry, stop, { name: "Best so far", price: i.pair.peak, money: true }];
}

/** "6:12" */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// ---------- live hits ----------

export type Hit = { status: "TARGET" | "STOP"; ts: number; price: number };

export const running = (i: CallItem): boolean => i.status === "OPEN" && i.entry !== null && i.live !== undefined;

/** What this Nifty price does to a running call (the server's own rule). */
export function hitBy(i: CallItem, nifty: number): Hit["status"] | null {
  if (!running(i) || !i.live || i.pair) return null; // a pair is closed by its own price
  const { stopLevel, targetLevel } = i.live;
  if (i.side === "CE") return nifty <= stopLevel ? "STOP" : nifty >= targetLevel ? "TARGET" : null;
  return nifty >= stopLevel ? "STOP" : nifty <= targetLevel ? "TARGET" : null;
}

/** Shows a hit seen in this browser until the server's own result arrives. */
export function withHits(items: CallItem[], hits: Record<string, Hit>): CallItem[] {
  return items.map((i) => {
    const h = i.status === "OPEN" ? hits[i.key] : undefined;
    return h ? { ...i, status: h.status, exitTs: h.ts, exitPrice: h.price } : i;
  });
}
