/** The day told from the data: numbered events on the Nifty line, three short handwritten
 * notes and The TradeLab Daily headline. Plain rules, no AI; the same data always gives the
 * same words (a template is picked by the date, so the wording changes from day to day). */

import type { ApiCandle, HeatCell, Quote } from "@/lib/api";

export type DayEvent = { i: number; time: string; text: string };
type Signal = { symbol: string; rank: number; edge_win: number };

const IST = "Asia/Kolkata";
const whole = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}%`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export const barTime = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: IST });

/** One of the templates, fixed for the day. */
function pick(day: string, options: string[]): string {
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length]!;
}

/** Open, day low / high, crossing the previous close, the sharpest 30 minutes and the close
 * (or "now" while live). Other events closer than 3 bars to a more important one are dropped. */
export function dayEvents(candles: ApiCandle[], prev: number, live: boolean): DayEvent[] {
  const n = candles.length;
  if (n < 2 || !(prev > 0)) return [];
  const close = candles.map((c) => Number(c.c));
  const high = candles.map((c) => Number(c.h));
  const low = candles.map((c) => Number(c.l));
  const ev: { i: number; rank: number; text: string }[] = [];

  const open = Number(candles[0]!.o);
  const gap = (open / prev - 1) * 100;
  ev.push({ i: 0, rank: 0, text: Math.abs(gap) < 0.1 ? `Opened flat at ${whole(open)}` : `Opened ${pct(gap)} at ${whole(open)}` });

  const last = close[n - 1]!;
  ev.push({ i: n - 1, rank: 0, text: `${live ? "Now" : "Closes"} ${whole(last)} (${pct((last / prev - 1) * 100)})` });

  const iLow = low.indexOf(Math.min(...low));
  const iHigh = high.indexOf(Math.max(...high));
  if (iLow > 0 && iLow < n - 1) ev.push({ i: iLow, rank: 2, text: `Low of the day, ${whole(low[iLow]!)}` });
  if (iHigh > 0 && iHigh < n - 1) ev.push({ i: iHigh, rank: 2, text: `High of the day, ${whole(high[iHigh]!)}` });

  const startUp = close[0]! >= prev;
  const cross = close.findIndex((c, k) => k > 0 && c >= prev !== startUp);
  if (cross > 0) ev.push({ i: cross, rank: 3, text: close[cross]! >= prev ? "Turns green" : "Slips into the red" });

  let best = { i: -1, d: 0 };
  for (let k = 6; k < n; k++) {
    const d = (close[k]! / close[k - 6]! - 1) * 100;
    if (Math.abs(d) > Math.abs(best.d)) best = { i: k, d };
  }
  if (best.i > 0 && Math.abs(best.d) >= 0.25) ev.push({ i: best.i, rank: 4, text: `${best.d > 0 ? "Sharp rise" : "Sharp fall"}, ${pct(best.d)} in 30 min` });

  // the open and the close always stay; the rest need 3 bars of room
  const kept = ev.filter((e) => e.rank === 0);
  for (const e of ev.filter((x) => x.rank > 0).sort((a, b) => a.rank - b.rank || a.i - b.i)) {
    if (!kept.some((k) => Math.abs(k.i - e.i) < 3)) kept.push(e);
  }
  return kept
    .sort((a, b) => a.i - b.i)
    .slice(0, 6)
    .map((e) => ({ i: e.i, time: barTime(candles[e.i]!.t), text: e.text }));
}

/** NSE industry (and the app's theme labels) as a plural, lower-case group. */
const GROUP: Record<string, string> = {
  Banks: "banks",
  "Financial Services": "finance names",
  "Information Technology": "IT",
  IT: "IT",
  "Oil Gas & Consumable Fuels": "oil & gas",
  "Oil Gas": "oil & gas",
  "Automobile and Auto Components": "autos",
  "Fast Moving Consumer Goods": "FMCG",
  Healthcare: "pharma",
  "Metals & Mining": "metals",
  Power: "power stocks",
  Construction: "infra",
  Telecommunication: "telecom",
  "Consumer Durables": "consumer names",
  "Capital Goods": "capital goods",
  "Construction Materials": "cement",
  "Consumer Services": "consumer services",
  Realty: "realty",
  Defence: "defence",
};
const group = (industry: string) => GROUP[industry] ?? industry.toLowerCase();

/** Who moved the Nifty: a stock's push is its index weight × its % move. */
export function heroNote(cells: HeatCell[], nifty: Quote | undefined, candles: ApiCandle[], day: string): string | null {
  if (!nifty) return null;
  const move = Number(nifty.change_pct);
  if (Math.abs(move) < 0.15) return pick(day, ["flat day, nothing big", "a sleepy day"]);
  const sign = Math.sign(move);
  const push = cells.map((c) => ({ c, v: c.weight * Number(c.change_pct) }));
  const total = sum(push.map((p) => p.v));
  if (cells.length > 0 && Math.sign(total) === sign) {
    const top = push.reduce((a, b) => (b.v * sign > a.v * sign ? b : a));
    if (top.v / total >= 0.5) return `${top.c.symbol} alone did half of it`;
    const groups = new Map<string, number>();
    // stocks without an industry belong to no group
    for (const p of push) if (p.c.industry) groups.set(group(p.c.industry), (groups.get(group(p.c.industry)) ?? 0) + p.v);
    const [name, v] = [...groups].reduce((a, b) => (b[1] * sign > a[1] * sign ? b : a), ["", 0]);
    if (v / total >= 0.5) return sign > 0 ? pick(day, [`${name} did the lifting ↓`, `${name} carried it ↓`]) : pick(day, [`${name} dragged it ↓`, `${name} pulled it down ↓`]);
    if (top.v / total >= 0.3) return `${top.c.symbol} did a third of it`;
  }
  const close = Number(nifty.ltp);
  const lo = Math.min(...candles.map((c) => Number(c.l)));
  const hi = Math.max(...candles.map((c) => Number(c.h)));
  if (move > 0 && candles.length && (close / lo - 1) * 100 >= 0.8) return "strong comeback from the low";
  if (move < 0 && candles.length && (1 - close / hi) * 100 >= 0.8) return "gave it all back from the high";
  return null;
}

const SECTOR: Record<string, string> = {
  BANKNIFTY: "banks",
  NIFTYIT: "IT",
  FINNIFTY: "finance",
  NIFTYPVTBANK: "private banks",
  NIFTYPSUBANK: "PSU banks",
  NIFTYAUTO: "autos",
  NIFTYPHARMA: "pharma",
  NIFTYFMCG: "FMCG",
  NIFTYMETAL: "metals",
  NIFTYENERGY: "energy",
  NIFTYREALTY: "realty",
  NIFTYINFRA: "infra",
  NIFTYMEDIA: "media",
  NIFTYCONSUMPTION: "consumption",
};
const sectorName = (q: Quote) => SECTOR[q.symbol] ?? q.name.replace(/^Nifty /, "");

/** Best two sectors and the worst one, e.g. "PSU banks & metals ran. IT asleep." */
export function sectorNote(sectors: Quote[]): string | null {
  if (sectors.length < 3) return null;
  const s = [...sectors].sort((a, b) => Number(b.change_pct) - Number(a.change_pct));
  const p = (q: Quote) => Number(q.change_pct);
  if (s.every((q) => p(q) >= 0)) return "everything green today";
  if (s.every((q) => p(q) < 0)) return "red everywhere";
  const [a, b] = [s[0]!, s[1]!];
  const z = s[s.length - 1]!;
  const lead = p(b) > 0 ? `${cap(sectorName(a))} & ${sectorName(b)} ran.` : `${cap(sectorName(a))} held up.`;
  return `${lead} ${cap(sectorName(z))} ${p(z) > -0.5 ? "asleep" : "got hit"}.`;
}

/** The latest scan's best ★ signal. */
export function patternNote(rows: Signal[]): string | null {
  if (rows.length === 0) return null;
  const best = [...rows].sort((a, b) => a.rank - b.rank || b.edge_win - a.edge_win)[0]!;
  return rows.length === 1 ? `${best.symbol} is the only clean one` : `${best.symbol} looks the cleanest ✓`;
}

/** The Daily's headline, e.g. "Banks carry Nifty to 26,184 as IT slips". */
export function headline(nifty: Quote | undefined, sectors: Quote[]): string {
  if (!nifty) return "The market today";
  const move = Number(nifty.change_pct);
  const level = whole(Number(nifty.ltp));
  if (Math.abs(move) < 0.15 || sectors.length < 2) return `Nifty ${Math.abs(move) < 0.15 ? "flat" : move > 0 ? "up" : "down"} at ${level}`;
  const s = [...sectors].sort((a, b) => Number(b.change_pct) - Number(a.change_pct));
  const top = s[0]!;
  const bottom = s[s.length - 1]!;
  if (move > 0) return `${cap(sectorName(top))} carry Nifty to ${level}${Number(bottom.change_pct) < 0 ? ` as ${sectorName(bottom)} slips` : ""}`;
  return `${cap(sectorName(bottom))} drag Nifty to ${level}${Number(top.change_pct) > 0 ? `; ${sectorName(top)} hold up` : ""}`;
}
