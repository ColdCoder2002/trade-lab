/** Paper rows moved to the newest tick between server syncs (display only).
 * The server stays the book of record: every sync (3 s) replaces these numbers. Each row moves
 * by (new price - server price) x qty, worked in whole paise so no float error creeps in. */

import type { Holding, MtfPosition, Position, Snapshot } from "./types";

const paise = (s: string) => Math.round(Number(s) * 100);
const rupees = (p: number) => (p / 100).toFixed(2);
const pct = (pnl: number, base: number) => (base ? ((pnl / base) * 100).toFixed(2) : null);

type Row = { token: string; qty: number; ltp: string | null };

/** The move since the server's price, in paise, or null when there is nothing to move. */
function move(row: Row, price: (token: string) => number | undefined): { ltp: number; delta: number } | null {
  const now = price(row.token);
  if (now === undefined || !(now > 0) || row.ltp === null || !row.qty) return null;
  const ltp = Math.round(now * 100);
  return { ltp, delta: (ltp - paise(row.ltp)) * row.qty };
}

function position(r: Position, price: (t: string) => number | undefined): Position {
  const m = move(r, price);
  if (!m) return r;
  const pnl = paise(r.pnl) + m.delta;
  const cost = r.avg ? paise(r.avg) * Math.abs(r.qty) : 0;
  return { ...r, ltp: rupees(m.ltp), unrealized: rupees(paise(r.unrealized) + m.delta), pnl: rupees(pnl), pnl_pct: pct(pnl, cost) };
}

function holding(r: Holding, price: (t: string) => number | undefined): Holding {
  const m = move(r, price);
  if (!m) return r;
  const pnl = paise(r.pnl) + m.delta;
  return {
    ...r,
    ltp: rupees(m.ltp),
    value: r.value === null ? null : rupees(paise(r.value) + m.delta),
    pnl: rupees(pnl),
    pnl_pct: pct(pnl, paise(r.invested)) ?? "0",
    day_change: rupees(paise(r.day_change) + m.delta),
  };
}

function mtf(r: MtfPosition, price: (t: string) => number | undefined): MtfPosition {
  const m = move(r, price);
  if (!m) return r;
  const pnl = paise(r.pnl) + m.delta;
  return {
    ...r,
    ltp: rupees(m.ltp),
    value: r.value === null ? null : rupees(paise(r.value) + m.delta),
    pnl: rupees(pnl),
    pnl_pct: pct(pnl, paise(r.own)) ?? "0",
    day_change: rupees(paise(r.day_change) + m.delta),
  };
}

export function liveSnapshot(s: Snapshot, price: (token: string) => number | undefined): Snapshot {
  return {
    ...s,
    positions: s.positions.map((r) => position(r, price)),
    holdings: s.holdings.map((r) => holding(r, price)),
    mtf: s.mtf?.map((r) => mtf(r, price)),
  };
}

/** Tokens whose prices move these rows (open positions, holdings, MTF). */
export function liveTokens(s: Snapshot | undefined): string[] {
  if (!s) return [];
  const rows: Row[] = [...s.positions, ...s.holdings, ...(s.mtf ?? [])];
  return [...new Set(rows.filter((r) => r.qty && r.token).map((r) => r.token))];
}
