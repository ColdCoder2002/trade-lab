/** F&O paper trading: what the server sends, and pure helpers for live P&L and fills. */

import type { ChainRow } from "@/lib/fno/live";

export type FnoProduct = "MIS" | "NRML";
/** Today's paper P&L after charges: closed trades + open positions at live prices. */
/** `title` is "Today", or the last session's date ("Fri 11 Dec") outside market days. */
export type DayPnl = { total: number; realised: number; open: number; trades: number; wins: number; title: string };
export type FnoSide = "buy" | "sell";

export type FnoWallet = {
  opening: string;
  locked?: string; // paper wallet: Rs 0 now (all Rs 10 lakh trades)
  cash: string;
  premium_held: string;
  margin_held: string;
  blocked: string;
  realized: string;
  charges: string;
  resets: number;
};

export type FnoPosition = {
  token: string;
  symbol: string;
  opt: "CE" | "PE";
  strike: string;
  expiry: string;
  lot_size: number;
  product: FnoProduct;
  qty: number; // negative = short; 0 = closed today
  avg: string | null;
  ltp: string | null;
  realized_today: string;
  charges_today: string;
  stop: string | null;
  target: string | null;
  trail: string | null;
  opened_ts: number | null;
  strategy?: string; // bought for this strategy's signal; empty = placed by the user
  auto?: boolean; // by the auto switch
};

export type FnoOrder = {
  id: number;
  token: string;
  symbol: string;
  opt: "CE" | "PE";
  strike: string;
  expiry: string;
  side: FnoSide;
  product: FnoProduct;
  kind: "MARKET" | "LIMIT" | "SLM";
  role: "ENTRY" | "EXIT" | "TARGET" | "STOP" | "SQUAREOFF" | "SETTLE";
  qty: number;
  lot_size: number;
  price: string | null;
  trigger: string | null;
  target: string | null;
  stop: string | null;
  trail: string | null;
  status: "OPEN" | "TRIGGERED" | "FILLED" | "CANCELLED" | "REJECTED";
  reason: string;
  fill_price: string | null;
  fill_ts: number | null;
  placed_ts: number;
  parent_id: number | null;
};

export type FnoMark = { token: string; opt: "CE" | "PE"; strike: string; side: FnoSide; role: FnoOrder["role"]; qty: number; price: string; ts: number };

export type FnoPaper = {
  wallet: FnoWallet;
  today: { realized: string; charges: string; trades: number; wins: number; stops: number };
  positions: FnoPosition[];
  orders: FnoOrder[];
  marks: FnoMark[];
  market_open: boolean;
  server_ts: number;
  /** the trading day the "today" figures belong to; the last session out of hours */
  day: string;
  is_today: boolean;
};

export type FnoOrderRequest = {
  token: string;
  side: FnoSide;
  product: FnoProduct;
  kind: "MARKET" | "LIMIT";
  lots: number;
  price?: string;
  target?: string;
  stop?: string;
  trail?: string;
};

export type FnoPlaced = { order: FnoOrder; snapshot: FnoPaper };

const LIVE_STATUS = new Set(["OPEN", "TRIGGERED"]);
export const isLive = (o: FnoOrder) => LIVE_STATUS.has(o.status);

/** Last price of every option in the live chain (ticks), by token. */
export function chainPrices(rows: ChainRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.ce) out.set(r.ce.token, Number(r.ce.ltp));
    if (r.pe) out.set(r.pe.token, Number(r.pe.ltp));
  }
  return out;
}

/** Options with an open position or a live order that the chain window does not price (another
 * expiry, a far strike): they get their own live ticks. */
export function outsideTokens(paper: FnoPaper | undefined, chain: Map<string, number>): string[] {
  if (!paper) return [];
  const want = new Set<string>();
  for (const p of paper.positions) if (p.qty !== 0) want.add(p.token);
  for (const o of paper.orders) if (isLive(o)) want.add(o.token);
  return [...want].filter((t) => !chain.has(t)).sort();
}

/** A position's price now: the live tick when the chain has it, else the server's quote. */
export function markPrice(p: FnoPosition, live: Map<string, number>): number | null {
  const v = live.get(p.token) ?? (p.ltp === null ? null : Number(p.ltp));
  return v === null || !Number.isFinite(v) ? null : v;
}

/** Unrealised P&L of an open position at `price`. */
export function openPnl(p: FnoPosition, price: number | null): number {
  if (!p.qty || p.avg === null || price === null) return 0;
  return (price - Number(p.avg)) * p.qty;
}

/** How far a stop / target sits from the entry, as "−10.00 pts · −₹650": what the position
 * makes or loses if it exits there. */
export function levelDistance(p: FnoPosition, level: string | null): string | null {
  if (level === null || !p.qty || p.avg === null) return null;
  const pts = (Number(level) - Number(p.avg)) * Math.sign(p.qty);
  const rs = pts * Math.abs(p.qty);
  const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
  const money = Math.abs(rs).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  return `${sign(pts)}${Math.abs(pts).toFixed(2)} pts · ${sign(rs)}₹${money}`;
}

/** Open P&L of all open positions at live prices (the Positions tab shows it). */
export function openTotal(paper: FnoPaper | undefined, live: Map<string, number>): number {
  return (paper?.positions ?? []).reduce((s, p) => s + openPnl(p, markPrice(p, live)), 0);
}

/** Today's P&L after charges: closed trades + open positions at live prices. */
export function dayPnl(paper: FnoPaper | undefined, live: Map<string, number>): DayPnl {
  if (!paper) return NO_TRADES;
  const realised = Number(paper.today.realized) - Number(paper.today.charges);
  const open = paper.positions.reduce((s, p) => s + openPnl(p, markPrice(p, live)), 0);
  return { total: realised + open, realised, open, trades: paper.today.trades, wins: paper.today.wins, title: dayTitle(paper) };
}

/** Did a live price reach a pending order's level? Then the page asks the server to fill it
 * now instead of waiting for the next minute's check. */
export function touched(orders: FnoOrder[], live: Map<string, number>): boolean {
  return orders.some((o) => {
    if (!isLive(o)) return false;
    const p = live.get(o.token);
    if (p === undefined || !Number.isFinite(p)) return false;
    if (o.kind === "MARKET") return true;
    const level = Number(o.kind === "LIMIT" ? o.price : o.trigger);
    if (!Number.isFinite(level)) return false;
    if (o.kind === "LIMIT") return o.side === "buy" ? p <= level : p >= level;
    return o.side === "buy" ? p >= level : p <= level;
  });
}

/** Has anything pending or open that needs the minute-by-minute check? */
export function needsWatch(paper: FnoPaper | undefined): boolean {
  return !!paper && (paper.orders.some(isLive) || paper.positions.some((p) => p.qty !== 0));
}

export function openPositions(paper: FnoPaper | undefined): FnoPosition[] {
  return paper ? paper.positions.filter((p) => p.qty !== 0) : [];
}

export function pendingOrders(paper: FnoPaper | undefined): FnoOrder[] {
  return paper ? paper.orders.filter((o) => isLive(o) && o.role === "ENTRY") : [];
}

/** Orders that ran today (filled, cancelled, rejected), newest first. An exit that was not
 * needed (the other one filled, or the position closed) is left out. */
export function doneOrders(paper: FnoPaper | undefined): FnoOrder[] {
  if (!paper) return [];
  const unused = (o: FnoOrder) => o.status === "CANCELLED" && (o.role === "STOP" || o.role === "TARGET");
  return paper.orders.filter((o) => !isLive(o) && !unused(o)).sort((a, b) => (b.fill_ts ?? b.placed_ts) - (a.fill_ts ?? a.placed_ts));
}

const ROLE_LABEL: Record<FnoOrder["role"], string> = {
  ENTRY: "",
  EXIT: "Exit",
  TARGET: "Target",
  STOP: "Stop loss",
  SQUAREOFF: "Square-off 15:15",
  SETTLE: "Expiry",
};
export const roleLabel = (r: FnoOrder["role"]) => ROLE_LABEL[r];

/** "NIFTY 25,900 CE" */
export function optionName(strike: string, opt: "CE" | "PE"): string {
  return `NIFTY ${Number(strike).toLocaleString("en-IN")} ${opt}`;
}

/** Where the price sits between stop (0) and target (1), for the progress bar on a card. */
export function exitProgress(p: FnoPosition, price: number | null): number | null {
  if (p.stop === null || p.target === null || price === null) return null;
  const sl = Number(p.stop);
  const tp = Number(p.target);
  if (tp === sl) return null;
  return Math.min(1, Math.max(0, (price - sl) / (tp - sl)));
}

export const NO_TRADES: DayPnl = { total: 0, realised: 0, open: 0, trades: 0, wins: 0, title: "Today" };

/** "Today", or "Fri 11 Dec" when the page shows the last session (night, weekend). */
export function dayTitle(paper: Pick<FnoPaper, "day" | "is_today"> | undefined): string {
  if (!paper || paper.is_today) return "Today";
  return new Date(`${paper.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).replace(",", "");
}

/** "Today's P&L" or "P&L · Fri 11 Dec". */
export const pnlTitle = (title: string) => (title === "Today" ? "Today's P&L" : `P&L · ${title}`);

const money = (v: number | null) => (v !== null && Number.isFinite(v) && v > 0 ? v.toFixed(2) : undefined);

/** The order as the API wants it (prices as 2-decimal strings; trail already in points). */
export function orderRequest(x: {
  token: string;
  action: FnoSide;
  product: FnoProduct;
  lots: number;
  limit: number | null;
  stop: number | null;
  target: number | null;
  trail: number | null;
}): FnoOrderRequest {
  const req: FnoOrderRequest = { token: x.token, side: x.action, product: x.product, kind: x.limit !== null ? "LIMIT" : "MARKET", lots: x.lots };
  const price = money(x.limit);
  const stop = money(x.stop);
  const target = money(x.target);
  const trail = stop ? money(x.trail) : undefined;
  if (price) req.price = price;
  if (stop) req.stop = stop;
  if (target) req.target = target;
  if (trail) req.trail = trail;
  return req;
}

/** One fill inside a round trip (the closed-trade sheet). */
export type FnoTripFill = { ts: number; side: FnoSide; role: FnoOrder["role"]; qty: number; price: string; charges: string };

/** From flat to flat: average prices, what closed it, the stop / target set, every charge. */
export type FnoTrip = {
  direction: "long" | "short";
  qty: number;
  opened_ts: number;
  closed_ts: number | null;
  avg_entry: string;
  avg_exit: string | null;
  closed_by: FnoOrder["role"] | null;
  trailed: boolean;
  stop: string | null;
  target: string | null;
  gross: string;
  charges: string;
  charges_detail: Record<string, string>;
  net: string;
  fills: FnoTripFill[];
};

export type FnoTrades = { token: string; symbol: string; opt: "CE" | "PE"; strike: string; expiry: string; product: FnoProduct; lot_size: number; trips: FnoTrip[] };

export type FnoExits = { token: string; product: FnoProduct; stop: string | null; target: string | null; trail: string | null };

export const CHARGE_NAMES: [string, string][] = [
  ["brokerage", "Brokerage"],
  ["stt", "STT"],
  ["exchange", "Exchange fee"],
  ["sebi", "SEBI fee"],
  ["stamp", "Stamp duty"],
  ["gst", "GST"],
];

/** How a round trip ended, in words. */
export function closedByText(t: FnoTrip): string {
  if (t.closed_by === null) return "Still open";
  if (t.closed_by === "STOP") return t.trailed ? "Trailing SL hit" : "Stop loss hit";
  return { ENTRY: "Closed by a new order", EXIT: "Exited by you", TARGET: "Target hit", SQUAREOFF: "Squared off at 15:15", SETTLE: "Settled at expiry" }[t.closed_by];
}

/** The same checks the server makes on a position's exits, shown before sending. */
export function exitsProblem(long: boolean, ltp: number | null, stop: number | null, target: number | null, trail: number | null): string | null {
  if (trail !== null && stop === null) return "A trailing stop needs a stop loss.";
  if (trail !== null && !(trail > 0)) return "The trailing step must be above 0.";
  if (stop !== null && !(stop > 0)) return "Stop loss must be above ₹0.";
  if (target !== null && !(target > 0)) return "Target must be above ₹0.";
  if (ltp === null) return null;
  if (stop !== null && (long ? stop >= ltp : stop <= ltp)) return `Stop loss must be ${long ? "below" : "above"} the current price (${ltp.toFixed(2)}).`;
  if (target !== null && (long ? target <= ltp : target >= ltp)) return `Target must be ${long ? "above" : "below"} the current price (${ltp.toFixed(2)}).`;
  return null;
}
