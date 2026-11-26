/** Orders and positions as lines on the chart: where each sits, its Rs P&L, and what a drag or ✕ does. Pure. */

import type { OrderChanges, PaperOrder, Product, Side, Snapshot } from "@/lib/paper/types";

export type LineKind = "entry" | "exit" | "target" | "stop" | "position";

/** Which order field a drag changes. "trigger" on an SL order moves its limit by the same amount. */
export type DragField = "price" | "trigger" | "target" | "stop";

export type LineAction =
  | { type: "cancel"; orderId: number }
  | { type: "clear"; orderId: number; field: "target" | "stop" }
  | { type: "exit"; product: Product }
  | { type: "sell"; product: Product; qty: number };

export type ChartLine = {
  key: string;
  kind: LineKind;
  price: number;
  qty: number; // signed for positions (negative = short)
  tag: string;
  pending: boolean; // dashed while the order waits; solid for an open position
  /** Rs P&L at `price` = (price - basis) * qty * dir; null when there is nothing to measure from. */
  basis: number | null;
  dir: 1 | -1;
  /** Live P&L for a position (from the server), shown instead of the formula. */
  pnl: string | null;
  drag: { order: PaperOrder; field: DragField } | null;
  action: LineAction;
  order: PaperOrder | null;
};

export const TICK = 0.05;

const LIVE = new Set(["OPEN", "TRIGGERED"]);
const KIND_TAG: Record<string, string> = { LIMIT: "LMT", SL: "SL", SLM: "SL-M", MARKET: "MKT" };

/** Snap to the NSE tick (Rs 0.05). */
export function snapTick(p: number): number {
  return Math.round(Math.round(p / TICK) * TICK * 100) / 100;
}

/** Rs P&L if the line's price is hit; null when it has no basis. */
export function pnlAt(line: ChartLine, price: number): number | null {
  if (line.basis === null) return null;
  return Math.round((price - line.basis) * Math.abs(line.qty) * line.dir * 100) / 100;
}

/** The price an order rests at on the chart (MARKET orders have none). */
export function restingPrice(o: PaperOrder): number | null {
  if (o.kind === "LIMIT") return num(o.price);
  if (o.kind === "SL" || o.kind === "SLM") return num(o.trigger);
  return null;
}

function num(v: string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const dirOf = (s: Side): 1 | -1 => (s === "buy" ? 1 : -1);

/** Open quantity and average price per product for one symbol (delivery = today's lots + holdings). */
export function openBook(snap: Snapshot, symbol: string): Map<Product, { qty: number; avg: number; pnl: string }> {
  const out = new Map<Product, { qty: number; avg: number; pnl: string }>();
  const add = (product: Product, qty: number, avg: number, pnl: string) => {
    if (!qty) return;
    const cur = out.get(product);
    if (!cur) {
      out.set(product, { qty, avg, pnl });
      return;
    }
    const total = cur.qty + qty;
    out.set(product, {
      qty: total,
      avg: (cur.avg * cur.qty + avg * qty) / total,
      pnl: ((Math.round(Number(cur.pnl) * 100) + Math.round(Number(pnl) * 100)) / 100).toFixed(2),
    });
  };
  for (const p of snap.positions) {
    if (p.symbol === symbol && p.qty !== 0 && p.avg !== null) add(p.product, p.qty, Number(p.avg), p.unrealized);
  }
  for (const h of snap.holdings) {
    if (h.symbol === symbol) add("CNC", h.qty, Number(h.avg), h.pnl);
  }
  return out;
}

/** Every line to draw for `symbol`. */
export function chartLines(snap: Snapshot | undefined, symbol: string): ChartLine[] {
  if (!snap) return [];
  const sym = symbol.toUpperCase();
  const book = openBook(snap, sym);
  const lines: ChartLine[] = [];

  // Only today's position is drawn (like TradingView); older delivery shares stay in Holdings.
  for (const p of snap.positions) {
    if (p.symbol !== sym || p.qty === 0 || p.avg === null) continue;
    const product = p.product;
    const avg = Number(p.avg);
    lines.push({
      key: `pos:${product}`,
      kind: "position",
      price: Math.round(avg * 100) / 100,
      qty: p.qty,
      tag: product === "MIS" ? "Intraday" : "Delivery",
      pending: false,
      basis: avg,
      dir: 1,
      pnl: p.unrealized,
      drag: null,
      // Exiting delivery would also sell older holdings, so ✕ opens a sell ticket for today's shares.
      action: product === "MIS" ? { type: "exit", product } : { type: "sell", product, qty: p.qty },
      order: null,
    });
  }

  for (const o of snap.orders) {
    if (o.symbol !== sym || !LIVE.has(o.status) || o.role === "SQUAREOFF") continue;
    const px = restingPrice(o);
    const field: DragField = o.kind === "LIMIT" ? "price" : "trigger";
    if (o.role === "TARGET" || o.role === "STOP" || o.role === "EXIT") {
      if (px === null) continue;
      const pos = book.get(o.product);
      lines.push({
        key: `o:${o.id}`,
        kind: o.role === "TARGET" ? "target" : o.role === "STOP" ? "stop" : "exit",
        price: px,
        qty: o.qty,
        tag: o.role === "TARGET" ? "TP" : o.role === "STOP" ? "SL" : `Exit ${KIND_TAG[o.kind]}`,
        pending: true,
        // A closing sell earns (price - avg); a closing buy (cover) earns (avg - price).
        basis: pos ? pos.avg : null,
        dir: o.side === "sell" ? 1 : -1,
        pnl: null,
        drag: { order: o, field },
        action: { type: "cancel", orderId: o.id },
        order: o,
      });
      continue;
    }
    // ENTRY: the order itself, plus its planned target / stop until it fills.
    if (px !== null) {
      lines.push({
        key: `o:${o.id}`,
        kind: "entry",
        price: px,
        qty: o.qty,
        tag: `${o.side === "buy" ? "Buy" : "Sell"} ${KIND_TAG[o.kind]}`,
        pending: true,
        basis: null,
        dir: dirOf(o.side),
        pnl: null,
        drag: { order: o, field },
        action: { type: "cancel", orderId: o.id },
        order: o,
      });
    }
    const basis = px ?? num(o.price);
    for (const leg of ["target", "stop"] as const) {
      const lp = num(o[leg]);
      if (lp === null) continue;
      lines.push({
        key: `o:${o.id}:${leg}`,
        kind: leg,
        price: lp,
        qty: o.qty,
        tag: leg === "target" ? "TP" : "SL",
        pending: true,
        basis,
        dir: dirOf(o.side),
        pnl: null,
        drag: { order: o, field: leg },
        action: { type: "clear", orderId: o.id, field: leg },
        order: o,
      });
    }
  }
  return lines;
}

/** The PATCH body for dragging a line to `price`. */
export function dragChanges(order: PaperOrder, field: DragField, price: number): OrderChanges {
  const p = price.toFixed(2);
  if (field === "target") return { target: p };
  if (field === "stop") return { stop: p };
  if (field === "price") return { price: p };
  if (order.kind === "SL" && order.price !== null && order.trigger !== null) {
    // Keep the gap between trigger and limit.
    const limit = Number(order.price) + (price - Number(order.trigger));
    return { trigger: p, price: Math.max(TICK, snapTick(limit)).toFixed(2) };
  }
  return { trigger: p };
}

/** What the "+" on the price axis offers at `price`: a limit on the near side, a stop on the far side. */
export function quickOrders(price: number, ltp: number | null): { side: Side; kind: "LIMIT" | "SLM"; label: string }[] {
  if (ltp === null || !Number.isFinite(ltp)) {
    return [
      { side: "buy", kind: "LIMIT", label: "Buy limit" },
      { side: "sell", kind: "LIMIT", label: "Sell limit" },
    ];
  }
  if (price <= ltp) {
    return [
      { side: "buy", kind: "LIMIT", label: "Buy limit" },
      { side: "sell", kind: "SLM", label: "Sell stop" },
    ];
  }
  return [
    { side: "sell", kind: "LIMIT", label: "Sell limit" },
    { side: "buy", kind: "SLM", label: "Buy stop" },
  ];
}
