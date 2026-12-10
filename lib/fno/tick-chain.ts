/** The live Nifty snapshot moved by Angel ticks in the browser: the same rules as
 * backend/fno/live/chain.py (IV from the bid / ask middle, Greeks from that IV, the summary). */

import type { Tick } from "@/lib/relay/packet";
import { EXCHANGE } from "@/lib/relay/packet";
import type { ChainRow, DepthLevel, LiveSnapshot, OptionSide, Price } from "./live";
import { greeks, impliedVol, yearsTo } from "./pricing";

export type TickOf = (exchange: number, token: string) => Tick | undefined;

// like Python's round(): rounds the exact binary value, so 7.235 (really 7.23499..) gives 7.23
const round = (v: number, digits: number) => Number(v.toFixed(digits));
const money = (v: number) => v.toFixed(2);
const pctOf = (now: number, prev: number) => (prev ? money(((now - prev) / prev) * 100) : null);

function priceFrom(p: Price, t: Tick | undefined): Price {
  if (!t || !(t.ltp > 0)) return p;
  const prev = Number(p.prev);
  return { ...p, ltp: money(t.ltp), change: money(t.ltp - prev), change_pct: pctOf(t.ltp, prev) };
}

/** One option with its newest tick, priced against the current spot. */
export function liveSide(s: OptionSide, t: Tick | undefined, strike: number, call: boolean, spot: number, years: number, rate: number): OptionSide {
  const ltp = t && t.ltp > 0 ? t.ltp : Number(s.ltp);
  const bid = t?.buy ? (t.buy[0]?.price ?? null) : s.bid === null ? null : Number(s.bid);
  const ask = t?.sell ? (t.sell[0]?.price ?? null) : s.ask === null ? null : Number(s.ask);
  const mid = bid && ask ? (bid + ask) / 2 : ltp;
  let iv: number | null = null;
  let g = null;
  if (spot > 0 && strike > 0 && mid > 0) {
    iv = impliedVol(mid, spot, strike, years, rate, call);
    if (iv !== null) g = greeks(spot, strike, years, iv, rate, call);
  }
  return {
    ...s,
    ltp: money(ltp),
    change_pct: pctOf(ltp, Number(s.prev)),
    oi: t?.oi ?? s.oi,
    volume: t?.volume ?? s.volume,
    bid: bid === null ? null : money(bid),
    ask: ask === null ? null : money(ask),
    iv: iv === null ? null : round(iv * 100, 2),
    delta: g ? round(g.delta, 4) : null,
    gamma: g ? round(g.gamma, 6) : null,
    theta: g ? round(g.theta, 2) : null,
    vega: g ? round(g.vega, 2) : null,
  };
}

const oi = (s: OptionSide | null) => s?.oi ?? 0;

/** a / b to 2 decimals, halves to even, as Python's Decimal.quantize does (whole numbers in). */
export function ratio2(a: number, b: number): string {
  const scaled = a * 100;
  let q = Math.floor(scaled / b);
  const rem = scaled - q * b;
  if (rem * 2 > b || (rem * 2 === b && q % 2 === 1)) q += 1;
  return (q / 100).toFixed(2);
}

/** The expiry price at which option buyers together would get the least (ties: lower strike). */
export function maxPain(rows: ChainRow[]): string | null {
  if (!rows.some((r) => oi(r.ce) || oi(r.pe))) return null;
  let best: { strike: string; paid: number } | null = null;
  for (const at of rows) {
    const x = Number(at.strike);
    let paid = 0;
    for (const r of rows) {
      const k = Number(r.strike);
      paid += Math.max(x - k, 0) * oi(r.ce) + Math.max(k - x, 0) * oi(r.pe);
    }
    if (!best || paid < best.paid || (paid === best.paid && x < Number(best.strike))) best = { strike: at.strike, paid };
  }
  return best?.strike ?? null;
}

type Summary = Pick<LiveSnapshot, "atm" | "pcr" | "max_pain" | "support" | "resistance" | "straddle" | "atm_iv">;

export function summarize(rows: ChainRow[], spot: number): Summary {
  if (!rows.length) return { atm: null, pcr: null, max_pain: null, support: null, resistance: null, straddle: null, atm_iv: null };
  let atm = rows[0];
  for (const r of rows) {
    const d = Math.abs(Number(r.strike) - spot);
    const best = Math.abs(Number(atm.strike) - spot);
    if (d < best || (d === best && Number(r.strike) < Number(atm.strike))) atm = r;
  }
  const calls = rows.reduce((a, r) => a + oi(r.ce), 0);
  const puts = rows.reduce((a, r) => a + oi(r.pe), 0);
  const topC = rows.reduce((a, r) => (oi(r.ce) > oi(a.ce) ? r : a), rows[0]);
  const topP = rows.reduce((a, r) => (oi(r.pe) > oi(a.pe) ? r : a), rows[0]);
  const ivs = [atm.ce?.iv, atm.pe?.iv].filter((v): v is number => v !== null && v !== undefined);
  return {
    atm: atm.strike,
    pcr: calls ? ratio2(puts, calls) : null,
    max_pain: maxPain(rows),
    support: oi(topP.pe) ? topP.strike : null,
    resistance: oi(topC.ce) ? topC.strike : null,
    straddle: atm.ce && atm.pe ? money(Number(atm.ce.ltp) + Number(atm.pe.ltp)) : null,
    atm_iv: ivs.length ? round(ivs.reduce((a, b) => a + b, 0) / ivs.length, 2) : null,
  };
}

function depthFrom(d: LiveSnapshot["depth"], t: Tick | undefined): LiveSnapshot["depth"] {
  if (!d || !t?.buy || !t.sell) return d;
  const lv = (x: { price: number; qty: number; orders: number }): DepthLevel => ({ price: money(x.price), qty: x.qty, orders: x.orders });
  return { ...d, buy: t.buy.map(lv), sell: t.sell.map(lv) };
}

/** Every token the page needs ticks for: [exchange, token]. */
export function snapshotTokens(s: LiveSnapshot): [number, string][] {
  const out: [number, string][] = [[EXCHANGE.nse_cm, s.index_token]];
  if (s.vix_token) out.push([EXCHANGE.nse_cm, s.vix_token]);
  if (s.future?.token) out.push([EXCHANGE.nse_fo, s.future.token]);
  for (const r of s.rows) for (const side of [r.ce, r.pe]) if (side) out.push([EXCHANGE.nse_fo, side.token]);
  return out;
}

/** HH:MM:SS in IST, like the server's time_ist. */
export function istTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false });
}

/** The snapshot with every tick laid over it and everything derived worked out again;
 * nowMs is the newest tick's time and becomes the snapshot's time. */
export function liveSnapshot(s: LiveSnapshot, tick: TickOf, nowMs: number): LiveSnapshot {
  const spot = priceFrom(s.spot, tick(EXCHANGE.nse_cm, s.index_token));
  const spotN = Number(spot.ltp);
  const years = yearsTo(s.expiry, nowMs);
  const rate = s.rate ?? 0.065;
  const rows = s.rows.map((r) => {
    const k = Number(r.strike);
    return {
      ...r,
      ce: r.ce && liveSide(r.ce, tick(EXCHANGE.nse_fo, r.ce.token), k, true, spotN, years, rate),
      pe: r.pe && liveSide(r.pe, tick(EXCHANGE.nse_fo, r.pe.token), k, false, spotN, years, rate),
    };
  });
  const fut = s.future && { ...s.future, ...priceFrom(s.future, s.future.token ? tick(EXCHANGE.nse_fo, s.future.token) : undefined) };
  return {
    ...s,
    time_ist: istTime(nowMs),
    spot,
    vix: s.vix && s.vix_token ? priceFrom(s.vix, tick(EXCHANGE.nse_cm, s.vix_token)) : s.vix,
    future: fut && { ...fut, basis: money(Number(fut.ltp) - spotN) },
    rows,
    ...summarize(rows, spotN),
    depth: s.depth ? depthFrom(s.depth, tick(EXCHANGE.nse_fo, s.depth.token)) : null,
  };
}
