/** Order ticket maths: form -> request, % offsets -> prices, risk / reward. Pure. */

import type { OrderKind, OrderRequest, Product, Side } from "@/lib/paper/types";

export type LegMode = "price" | "pct";

export type TicketForm = {
  symbol: string;
  side: Side;
  product: Product;
  kind: OrderKind;
  qty: string;
  price: string;
  trigger: string;
  useTarget: boolean;
  useStop: boolean;
  legMode: LegMode;
  target: string; // price or % (see legMode)
  stop: string;
};

export function newTicket(symbol: string, side: Side, product: Product = "CNC"): TicketForm {
  return {
    symbol,
    side,
    product,
    kind: "MARKET",
    qty: "1",
    price: "",
    trigger: "",
    useTarget: false,
    useStop: false,
    legMode: "pct",
    target: "",
    stop: "",
  };
}

/** Round to the paisa (prices are sent as exact strings). */
export function paise(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

/** The price the order is expected to fill at. */
export function entryPrice(f: TicketForm, ltp: number): number {
  if ((f.kind === "LIMIT" || f.kind === "SL") && Number(f.price) > 0) return Number(f.price);
  if (f.kind === "SLM" && Number(f.trigger) > 0) return Number(f.trigger);
  return ltp;
}

/** Target / stop as prices: a % is measured from the entry, in the trade's favour / against. */
export function legPrices(f: TicketForm, ltp: number): { target?: number; stop?: number } {
  const entry = entryPrice(f, ltp);
  const s = f.side === "buy" ? 1 : -1;
  const conv = (v: string, dir: 1 | -1): number | undefined => {
    const n = Number(v);
    if (!v || !Number.isFinite(n) || n <= 0) return undefined;
    return f.legMode === "pct" ? entry * (1 + (dir * s * n) / 100) : n;
  };
  return {
    target: f.useTarget ? conv(f.target, 1) : undefined,
    stop: f.useStop ? conv(f.stop, -1) : undefined,
  };
}

export function riskReward(f: TicketForm, ltp: number): { risk?: number; reward?: number; ratio?: number } {
  const entry = entryPrice(f, ltp);
  const qty = Math.max(0, Math.floor(Number(f.qty) || 0));
  const { target, stop } = legPrices(f, ltp);
  const reward = target !== undefined ? Math.abs(target - entry) * qty : undefined;
  const risk = stop !== undefined ? Math.abs(entry - stop) * qty : undefined;
  const ratio = risk && reward !== undefined ? reward / risk : undefined;
  return { risk, reward, ratio };
}

/** A message for the first problem the form has, else null (the server checks again). */
export function formError(f: TicketForm, ltp: number): string | null {
  const qty = Number(f.qty);
  if (!Number.isInteger(qty) || qty < 1) return "Enter a whole quantity of 1 or more.";
  if ((f.kind === "LIMIT" || f.kind === "SL") && !(Number(f.price) > 0)) return "Enter a limit price.";
  if ((f.kind === "SL" || f.kind === "SLM") && !(Number(f.trigger) > 0)) return "Enter a trigger price.";
  const entry = entryPrice(f, ltp);
  const s = f.side === "buy" ? 1 : -1;
  const { target, stop } = legPrices(f, ltp);
  if (f.useTarget && target === undefined) return "Enter a target.";
  if (f.useStop && stop === undefined) return "Enter a stop-loss.";
  if (target !== undefined && (target - entry) * s <= 0) return `Target must be ${s > 0 ? "above" : "below"} the entry.`;
  if (stop !== undefined && (stop - entry) * s >= 0) return `Stop-loss must be ${s > 0 ? "below" : "above"} the entry.`;
  return null;
}

export function toRequest(f: TicketForm, ltp: number, source: OrderRequest["source"] = "manual"): OrderRequest {
  const req: OrderRequest = {
    symbol: f.symbol,
    side: f.side,
    product: f.product,
    kind: f.kind,
    qty: Math.floor(Number(f.qty)),
    source,
  };
  if (f.kind === "LIMIT" || f.kind === "SL") req.price = paise(Number(f.price));
  if (f.kind === "SL" || f.kind === "SLM") req.trigger = paise(Number(f.trigger));
  const { target, stop } = legPrices(f, ltp);
  if (target !== undefined) req.target = paise(target);
  if (stop !== undefined) req.stop = paise(stop);
  return req;
}

/** Shares a sum of money buys at a price (delivery: full price; intraday: with leverage). */
export function qtyFor(amount: number, price: number, product: Product, leverage: number): number {
  if (!(price > 0) || !(amount > 0)) return 0;
  return Math.floor((amount * (product === "MIS" ? leverage : 1)) / price);
}
