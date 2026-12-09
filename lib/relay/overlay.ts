import type { Tick } from "./packet";

/** Anything with a price and a previous close: quotes, heatmap cells, movers rows. */
export type Priced = {
  token?: string;
  ltp: string;
  prev_close: string;
  change_pct: string;
  change?: string;
  open?: string;
  high?: string;
  low?: string;
  volume?: number;
};

const money = (v: number) => v.toFixed(2);

/** The row with the newest tick laid over it. Change is against the API's previous close;
 * fields the row does not have are left out, fields the tick does not carry are kept. */
export function withTick<T extends Priced>(row: T, t: Tick | undefined): T {
  if (!t || !(t.ltp > 0)) return row;
  const prev = Number(row.prev_close);
  const change = t.ltp - prev;
  const out: Priced = { ...row, ltp: money(t.ltp), change_pct: prev ? money((change / prev) * 100) : row.change_pct };
  if (row.change !== undefined) out.change = money(change);
  if (row.open !== undefined && t.open) out.open = money(t.open);
  if (row.high !== undefined && t.high) out.high = money(t.high);
  if (row.low !== undefined && t.low) out.low = money(t.low);
  if (row.volume !== undefined && t.volume !== undefined) out.volume = t.volume;
  return out as T;
}

/** Is the stream quiet: nothing for these keys within `ms` of now (counting from `since`)? */
export function quiet(lastTick: number, since: number, now: number, ms: number): boolean {
  return now - Math.max(lastTick, since) > ms;
}
