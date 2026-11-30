/** Small display helpers for the paper trading page. Pure. */

import type { PaperOrder, Status } from "@/lib/paper/types";

export type OrderGroup = { order: PaperOrder; legs: PaperOrder[] };

const LIVE: Status[] = ["OPEN", "TRIGGERED"];

/** Bracket legs sit under their entry; a group is "open" while any of its orders is live. */
export function groupOrders(rows: PaperOrder[]): { open: OrderGroup[]; done: OrderGroup[] } {
  const ids = new Set(rows.map((r) => r.id));
  const legs = new Map<number, PaperOrder[]>();
  for (const r of rows) {
    if (r.parent_id !== null && ids.has(r.parent_id)) legs.set(r.parent_id, [...(legs.get(r.parent_id) ?? []), r]);
  }
  const open: OrderGroup[] = [];
  const done: OrderGroup[] = [];
  for (const r of rows) {
    if (r.parent_id !== null && ids.has(r.parent_id)) continue;
    const g = { order: r, legs: (legs.get(r.id) ?? []).sort((a, b) => a.id - b.id) };
    const live = [g.order, ...g.legs].some((o) => LIVE.includes(o.status));
    (live ? open : done).push(g);
  }
  return { open, done };
}

const ROLE: Record<string, string> = { TARGET: "Target", STOP: "Stop-loss", EXIT: "Exit", SQUAREOFF: "Auto square-off" };

export function orderLabel(o: PaperOrder): string {
  const kind = o.kind === "SLM" ? "SL-M" : o.kind === "MARKET" ? "Market" : o.kind === "LIMIT" ? "Limit" : "SL";
  const parts = [ROLE[o.role] ? `${ROLE[o.role]} · ${kind}` : kind];
  if (o.price && o.kind !== "MARKET") parts.push(`@ ${o.price}`);
  if (o.trigger) parts.push(`trg ${o.trigger}`);
  if (o.role === "ENTRY" && (o.target || o.stop)) parts.push(`[T ${o.target ?? "—"} / SL ${o.stop ?? "—"}]`);
  return parts.join(" ");
}

export function statusTone(s: Status): string {
  if (s === "FILLED") return "bg-emerald-500/15 text-emerald-400";
  if (s === "REJECTED") return "bg-red-500/15 text-red-400";
  if (s === "CANCELLED") return "bg-zinc-800 text-zinc-400";
  return "bg-amber-500/15 text-amber-400";
}

/** Sum decimal strings to the paisa without float drift. */
export function sumPnl(values: string[]): string {
  const paise = values.reduce((acc, v) => acc + Math.round(Number(v) * 100), 0);
  return (paise / 100).toFixed(2);
}

/** "4.00" -> "4x", "2.86" -> "2.86x". */
export function levText(v: string | number): string {
  return `${Number(v).toFixed(2).replace(/\.?0+$/, "")}x`;
}

/** a - b for decimal strings, to the paisa. */
export function minus(a: string, b: string): string {
  return ((Math.round(Number(a) * 100) - Math.round(Number(b) * 100)) / 100).toFixed(2);
}

/** part as a % of whole, one decimal ("16.6"); "0.0" when whole is zero. */
export function share(part: string, whole: string): string {
  const w = Number(whole);
  return w ? ((Number(part) / w) * 100).toFixed(1) : "0.0";
}

/** % change from base to now, two decimals, signed ("+3.31", "-0.22"). */
export function changePct(now: string, base: string): string {
  const b = Number(base);
  if (!b) return "+0.00";
  const v = ((Number(now) - b) / b) * 100;
  return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(2)}`;
}
