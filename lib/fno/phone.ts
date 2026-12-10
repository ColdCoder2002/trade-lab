/** Phone F&O screens: which screen the URL asks for, chain columns, quick lots. Pure helpers. */

import { clampLots } from "@/lib/fno/chain-view";
import type { Bar, ChainRow, Side } from "@/lib/fno/live";

// ---------- screens ----------

export type PhoneView =
  | { name: "home"; tab: HomeTab }
  | { name: "nifty" }
  | { name: "chain" }
  | { name: "chart"; token: string | null }
  | { name: "order"; token: string; action: "buy" | "sell" };

export type HomeTab = "explore" | "positions" | "orders";
const TABS: HomeTab[] = ["explore", "positions", "orders"];

/** Read the screen from the URL (?v=chain, ?v=chart&t=<token>, ?v=order&t=<token>&a=sell). */
export function readView(p: { get: (k: string) => string | null }): PhoneView {
  const v = p.get("v");
  const t = p.get("t");
  if (v === "nifty" || v === "chain") return { name: v };
  if (v === "chart") return { name: "chart", token: t && t !== "nifty" ? t : null };
  if (v === "order" && t) return { name: "order", token: t, action: p.get("a") === "sell" ? "sell" : "buy" };
  const tab = p.get("tab");
  return { name: "home", tab: TABS.includes(tab as HomeTab) ? (tab as HomeTab) : "explore" };
}

/** The URL query for a screen ("" for the F&O home). */
export function viewQuery(v: PhoneView): string {
  switch (v.name) {
    case "home":
      return v.tab === "explore" ? "" : `?tab=${v.tab}`;
    case "nifty":
    case "chain":
      return `?v=${v.name}`;
    case "chart":
      return `?v=chart&t=${v.token ?? "nifty"}`;
    case "order":
      return `?v=order&t=${v.token}&a=${v.action}`;
  }
}

/** The option whose depth the live call should carry: the one on an option chart or order page. */
export function depthToken(v: PhoneView): string | undefined {
  if (v.name === "order") return v.token;
  if (v.name === "chart" && v.token) return v.token;
  return undefined;
}

// ---------- chain columns ----------

export const PHONE_COLUMNS = [
  { key: "ltp", label: "Price" },
  { key: "oi", label: "OI" },
  { key: "chg", label: "OI chg" },
  { key: "vol", label: "Volume" },
  { key: "iv", label: "IV" },
  { key: "delta", label: "Delta" },
  { key: "theta", label: "Theta" },
  { key: "gamma", label: "Gamma" },
  { key: "vega", label: "Vega" },
] as const;
export type PhoneColumn = (typeof PHONE_COLUMNS)[number]["key"];
export const PHONE_COLUMNS_KEY = "tl.fno.phonecols.v1";
const ALL: PhoneColumn[] = PHONE_COLUMNS.map((c) => c.key);

/** Saved columns in the fixed order; the price column is always there. */
export function parsePhoneColumns(raw: string | null): PhoneColumn[] {
  if (raw === null) return ALL;
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return ALL;
    return ALL.filter((k) => k === "ltp" || v.includes(k));
  } catch {
    return ALL;
  }
}

export function togglePhoneColumn(cols: PhoneColumn[], key: PhoneColumn): PhoneColumn[] {
  if (key === "ltp") return cols;
  const on = cols.includes(key) ? cols.filter((k) => k !== key) : [...cols, key];
  return ALL.filter((k) => k === "ltp" || on.includes(k));
}

// ---------- strikes ----------

export type Money = "ATM" | "ITM" | "OTM";

export function moneyness(side: Side, strike: string, atm: string | null, spot: number): Money {
  if (atm !== null && Number(strike) === Number(atm)) return "ATM";
  const k = Number(strike);
  return (side === "ce" ? k < spot : k > spot) ? "ITM" : "OTM";
}

/** Strikes within `around` steps of the ATM one, in chain order. */
export function nearStrikes(rows: ChainRow[], atm: string | null, around = 2): ChainRow[] {
  if (!rows.length) return [];
  const i = atm === null ? -1 : rows.findIndex((r) => Number(r.strike) === Number(atm));
  const at = i < 0 ? Math.floor(rows.length / 2) : i;
  return rows.slice(Math.max(0, at - around), at + around + 1);
}

/** Lowest low and highest high of the bars (today's range on the Nifty page). */
export function dayRange(bars: Bar[]): { low: number; high: number } | null {
  if (!bars.length) return null;
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars) {
    low = Math.min(low, b.l);
    high = Math.max(high, b.h);
  }
  return { low, high };
}

// ---------- order page ----------

/** A quick-lots chip: the first tap sets that many lots, each tap after adds them again. */
export function quickLots(current: number, lastChip: number | null, chip: number): number {
  return clampLots(lastChip === chip ? current + chip : chip);
}

/** Next limit price after a tick up / down (never under one tick). */
export function stepPrice(price: number, ticks: number, tick = 0.05): number {
  const next = Math.round((price + ticks * tick) / tick) * tick;
  return Math.max(tick, Number(next.toFixed(2)));
}
