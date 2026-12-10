/** Live Nifty page: API types and pure helpers (formatting, chain maths, live candles). */

export type Price = { ltp: string; prev: string; change: string; change_pct: string | null };
export type FuturePrice = Price & { symbol: string; expiry: string; basis: string; /** Angel NFO token (live ticks) */ token?: string };

export type OptionSide = {
  token: string;
  symbol: string;
  ltp: string;
  prev: string;
  change_pct: string | null;
  oi: number;
  volume: number;
  bid: string | null;
  ask: string | null;
  iv: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
};

export type ChainRow = { strike: string; ce: OptionSide | null; pe: OptionSide | null };
export type ExpiryInfo = { date: string; days: number; monthly: boolean };
export type DepthLevel = { price: string; qty: number; orders: number };

export type LiveSnapshot = {
  underlying: string;
  label: string;
  index_token: string;
  /** Angel NSE token of India VIX (live ticks) */
  vix_token?: string;
  /** yearly risk-free rate the server prices with */
  rate?: number;
  time_ist: string;
  spot: Price;
  future: FuturePrice | null;
  vix: Price | null;
  lot_size: number;
  strike_step: string | null;
  expiries: ExpiryInfo[];
  expiry: string;
  rows: ChainRow[];
  atm: string | null;
  pcr: string | null;
  max_pain: string | null;
  support: string | null;
  resistance: string | null;
  straddle: string | null;
  atm_iv: number | null;
  depth: { token: string; buy: DepthLevel[]; sell: DepthLevel[] } | null;
  timing: { db_ms: number; angel_ms: number; calc_ms: number };
};

export type PrevOi = { available: boolean; oi: Record<string, number> };

export type FnoCandle = { t: number; o: string; h: string; l: string; c: string; v: number };
export type FnoChart = {
  token: string;
  kind: "INDEX" | "FUT" | "CE" | "PE";
  candles: FnoCandle[];
  oi: { t: number; v: number }[];
  greeks: { t: number; iv: number | null; delta: number | null; theta: number | null }[];
};

export type Side = "ce" | "pe";

// ---------- formatting (display only) ----------

const n2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export const f2 = (v: string | number | null | undefined): string => (v === null || v === undefined ? "—" : n2.format(Number(v)));
export const f0 = (v: string | number | null | undefined): string => (v === null || v === undefined ? "—" : n0.format(Number(v)));

/** "+1.25" / "−0.40" with a real minus sign. */
export function sg(v: string | number | null | undefined, digits = 2): string {
  if (v === null || v === undefined) return "—";
  const n = Number(v);
  const body = digits === 0 ? n0.format(Math.abs(n)) : n2.format(Math.abs(n));
  return `${n >= 0 ? "+" : "−"}${body}`;
}

export function pc(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  const n = Number(v);
  return `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}%`;
}

export function fixed(v: number | null | undefined, digits: number): string {
  return v === null || v === undefined ? "—" : v.toFixed(digits);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-08" -> "08 Dec". */
export function expiryLabel(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d} ${MONTHS[Number(m) - 1]}`;
}

/** "08 Dec · Weekly" etc. */
export function expiryLong(e: ExpiryInfo): string {
  return `${expiryLabel(e.date)} · ${e.monthly ? "Monthly" : "Weekly"}`;
}

export const sideLabel = (s: Side): "CE" | "PE" => (s === "ce" ? "CE" : "PE");

// ---------- chain maths ----------

/** Rows before the spot line: the line sits between the last strike <= spot and the next. */
export function spotIndex(rows: ChainRow[], spot: number): number {
  const i = rows.findIndex((r) => Number(r.strike) > spot);
  return i === -1 ? rows.length : i;
}

export function maxOi(rows: ChainRow[]): number {
  let m = 0;
  for (const r of rows) m = Math.max(m, r.ce?.oi ?? 0, r.pe?.oi ?? 0);
  return m;
}

export type OiChange = { chg: number; pct: number | null };

export function oiChange(side: OptionSide | null, prev: PrevOi | undefined): OiChange | null {
  if (!side || !prev?.available) return null;
  const before = prev.oi[side.token];
  if (before === undefined) return null;
  return { chg: side.oi - before, pct: before ? ((side.oi - before) / before) * 100 : null };
}

/** In the money: calls below the spot, puts above it. */
export function itm(side: Side, strike: string, spot: number): boolean {
  return side === "ce" ? Number(strike) < spot : Number(strike) > spot;
}

export type HeatMode = "oi" | "chg" | "iv" | "px";
export const HEAT_LABEL: Record<HeatMode, string> = { oi: "OI", chg: "ΔOI", iv: "IV", px: "Chg%" };

export type HeatScale = { maxOi: number; maxChg: number; ivLo: number; ivHi: number };

export function heatScale(rows: ChainRow[], prev: PrevOi | undefined): HeatScale {
  let maxChg = 0;
  const ivs: number[] = [];
  for (const r of rows) {
    for (const s of [r.ce, r.pe]) {
      const c = oiChange(s, prev);
      if (c) maxChg = Math.max(maxChg, Math.abs(c.chg));
      if (s?.iv !== null && s?.iv !== undefined) ivs.push(s.iv);
    }
  }
  return { maxOi: maxOi(rows), maxChg, ivLo: ivs.length ? Math.min(...ivs) : 0, ivHi: ivs.length ? Math.max(...ivs) : 0 };
}

export type Heat = { width: number; tone: "side" | "down" | "amber" | "up" | "dn" };

/** Width (0-1) and colour of the bar behind a chain price. */
export function heat(mode: HeatMode, side: OptionSide | null, prev: PrevOi | undefined, sc: HeatScale): Heat {
  if (!side) return { width: 0, tone: "side" };
  if (mode === "oi") return { width: sc.maxOi ? side.oi / sc.maxOi : 0, tone: "side" };
  if (mode === "chg") {
    const c = oiChange(side, prev);
    if (!c || !sc.maxChg) return { width: 0, tone: "side" };
    return { width: Math.abs(c.chg) / sc.maxChg, tone: c.chg < 0 ? "down" : "side" };
  }
  if (mode === "iv") {
    if (side.iv === null) return { width: 0, tone: "amber" };
    const span = sc.ivHi - sc.ivLo;
    return { width: span ? (side.iv - sc.ivLo) / span : 1, tone: "amber" };
  }
  const p = Number(side.change_pct ?? 0);
  return { width: Math.min(1, Math.abs(p) / 60), tone: p >= 0 ? "up" : "dn" };
}

/** Find a contract in the snapshot by token. */
export function findSide(rows: ChainRow[], token: string): { row: ChainRow; side: Side; q: OptionSide } | null {
  for (const row of rows) {
    if (row.ce?.token === token) return { row, side: "ce", q: row.ce };
    if (row.pe?.token === token) return { row, side: "pe", q: row.pe };
  }
  return null;
}

/** The strike the live window is centred on: the spot rounded to the strike step (stable
 * between polls, so the query key changes only when the ATM strike does). */
export function centre(spot: number, step: number): number {
  return step > 0 ? Math.round(spot / step) * step : Math.round(spot);
}

// ---------- chart tabs ----------

export type ChartTab = { kind: "index" } | { kind: "option"; token: string; strike: string; side: Side; expiry: string };
export const MAX_TABS = 6;

/** Open (or switch to) a tab; past the limit the oldest option tab is closed. */
export function openTab(tabs: ChartTab[], tab: ChartTab): { tabs: ChartTab[]; active: number } {
  const same = (t: ChartTab) => (t.kind === "index" ? tab.kind === "index" : tab.kind === "option" && t.token === tab.token);
  const found = tabs.findIndex(same);
  if (found !== -1) return { tabs, active: found };
  let next = [...tabs, tab];
  if (next.length > MAX_TABS) next = [next[0], ...next.slice(2)];
  return { tabs: next, active: next.length - 1 };
}

export function closeTab(tabs: ChartTab[], active: number, i: number): { tabs: ChartTab[]; active: number } {
  if (i === 0) return { tabs, active };
  const next = tabs.filter((_, j) => j !== i);
  return { tabs: next, active: active >= i ? Math.max(0, active - 1) : active };
}

// ---------- live candles ----------

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };

export function toBars(c: FnoCandle[]): Bar[] {
  return c.map((x) => ({ t: x.t, o: Number(x.o), h: Number(x.h), l: Number(x.l), c: Number(x.c), v: x.v }));
}

const FIVE = 300;

/** Fold a live price into 5-minute candles: update the current one or start the next. */
export function withLive(bars: Bar[], price: number, nowSec: number): Bar[] {
  if (!bars.length || !(price > 0)) return bars;
  const bucket = nowSec - (nowSec % FIVE);
  const last = bars[bars.length - 1];
  if (bucket < last.t) return bars;
  if (bucket === last.t) {
    return [...bars.slice(0, -1), { ...last, c: price, h: Math.max(last.h, price), l: Math.min(last.l, price) }];
  }
  if (bucket - last.t > 6 * 3600) return bars; // a new session: wait for the real candle
  return [...bars, { t: bucket, o: price, h: price, l: price, c: price, v: 0 }];
}

// ---------- freshness ----------

export const STALE_AFTER_S = 5;

export function ageSeconds(updatedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - updatedAt) / 1000));
}

/** Short Indian units for big counts: 1,23,45,650 -> "1.23Cr", 4,56,700 -> "4.6L". */
export function compact(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e7) return `${sign}${(a / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${sign}${(a / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(1)}K`;
  return `${sign}${n0.format(a)}`;
}

/** Option tokens worth loading before a click: the ATM strike first, then outwards
 * (`around` strikes each side), call before put. */
export function nearAtmTokens(rows: ChainRow[], atm: string | null, around = 2): string[] {
  const i = rows.findIndex((r) => r.strike === atm);
  if (i === -1) return [];
  const order = [i];
  for (let d = 1; d <= around; d++) order.push(i - d, i + d);
  const out: string[] = [];
  for (const j of order) {
    const r = rows[j];
    if (!r) continue;
    if (r.ce) out.push(r.ce.token);
    if (r.pe) out.push(r.pe.token);
  }
  return out;
}
