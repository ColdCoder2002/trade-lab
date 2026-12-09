/** Angel SmartAPI WebSocket V2 binary ticks (little-endian). Shared by the relay and the browser. */

export const MODE = { ltp: 1, quote: 2, snap: 3 } as const;
export const EXCHANGE = { nse_cm: 1, nse_fo: 2, bse_cm: 3, bse_fo: 4 } as const;

const LTP_LEN = 51;
const QUOTE_LEN = 123;
const SNAP_LEN = 379;

export type Level = { price: number; qty: number; orders: number };

export type Tick = {
  mode: number;
  exchange: number;
  token: string;
  /** exchange time, ms since epoch */
  at: number;
  /** rupees (Angel sends paise) */
  ltp: number;
  volume?: number;
  open?: number;
  high?: number;
  low?: number;
  /** previous close */
  close?: number;
  oi?: number;
  buy?: Level[];
  sell?: Level[];
};

/** The token sits in bytes 2..27, zero-padded. */
export function packetToken(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf, 2, Math.min(25, Math.max(0, buf.byteLength - 2)));
  let s = "";
  for (const b of bytes) {
    if (b === 0) break;
    s += String.fromCharCode(b);
  }
  return s;
}

export function packetExchange(buf: ArrayBuffer): number {
  return buf.byteLength > 1 ? new DataView(buf).getUint8(1) : 0;
}

const num = (v: DataView, at: number) => Number(v.getBigInt64(at, true));
const rs = (v: DataView, at: number) => num(v, at) / 100;

/** Parse one packet; null when it is too short to be a tick. */
export function parseTick(buf: ArrayBuffer): Tick | null {
  if (buf.byteLength < LTP_LEN) return null;
  const v = new DataView(buf);
  const t: Tick = {
    mode: v.getUint8(0),
    exchange: v.getUint8(1),
    token: packetToken(buf),
    at: num(v, 35),
    ltp: rs(v, 43),
  };
  if (buf.byteLength >= QUOTE_LEN) {
    t.volume = num(v, 67);
    t.open = rs(v, 91);
    t.high = rs(v, 99);
    t.low = rs(v, 107);
    t.close = rs(v, 115);
  }
  if (buf.byteLength >= SNAP_LEN) {
    t.oi = num(v, 131);
    const buy: Level[] = [];
    const sell: Level[] = [];
    for (let i = 0; i < 10; i++) {
      const at = 147 + i * 20;
      const level = { qty: num(v, at + 2), price: rs(v, at + 10), orders: v.getInt16(at + 18, true) };
      if (level.price <= 0) continue;
      (v.getInt16(at, true) === 1 ? buy : sell).push(level);
    }
    t.buy = buy;
    t.sell = sell;
  }
  return t;
}

export type Want = Partial<Record<number, string[]>>;

/** Subscribe / unsubscribe request for Angel. */
export function request(action: 0 | 1, mode: number, want: Want, id = "tl"): string {
  const tokenList = Object.entries(want)
    .filter(([, tokens]) => tokens && tokens.length > 0)
    .map(([ex, tokens]) => ({ exchangeType: Number(ex), tokens }));
  return JSON.stringify({ correlationID: id, action, params: { mode, tokenList } });
}

/** "exchange:token" */
export const keyOf = (exchange: number, token: string) => `${exchange}:${token}`;
