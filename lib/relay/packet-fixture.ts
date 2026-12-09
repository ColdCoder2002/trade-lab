// Test helper: builds packets the way Angel lays them out.

/** A packet laid out like Angel's (little-endian, prices in paise). */
export function makePacket(o: {
  mode: number;
  exchange: number;
  token: string;
  at?: number;
  ltp: number;
  volume?: number;
  ohlc?: [number, number, number, number];
  oi?: number;
  levels?: { buy: boolean; qty: number; price: number; orders: number }[];
}): ArrayBuffer {
  const len = o.mode === 3 ? 379 : o.mode === 2 ? 123 : 51;
  const buf = new ArrayBuffer(len);
  const v = new DataView(buf);
  v.setUint8(0, o.mode);
  v.setUint8(1, o.exchange);
  [...o.token].forEach((c, i) => v.setUint8(2 + i, c.charCodeAt(0)));
  v.setBigInt64(35, BigInt(o.at ?? 0), true);
  v.setBigInt64(43, BigInt(Math.round(o.ltp * 100)), true);
  if (len >= 123) {
    v.setBigInt64(67, BigInt(o.volume ?? 0), true);
    const [op, hi, lo, cl] = o.ohlc ?? [0, 0, 0, 0];
    [op, hi, lo, cl].forEach((p, i) => v.setBigInt64(91 + i * 8, BigInt(Math.round(p * 100)), true));
  }
  if (len >= 379) {
    v.setBigInt64(131, BigInt(o.oi ?? 0), true);
    (o.levels ?? []).forEach((l, i) => {
      const at = 147 + i * 20;
      v.setInt16(at, l.buy ? 1 : 0, true);
      v.setBigInt64(at + 2, BigInt(l.qty), true);
      v.setBigInt64(at + 10, BigInt(Math.round(l.price * 100)), true);
      v.setInt16(at + 18, l.orders, true);
    });
  }
  return buf;
}
