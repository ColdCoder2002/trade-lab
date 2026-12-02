/** Mock data for the live Nifty page (spot 25,893.25, 21 strikes, 65 lot). */

const STRIKES = Array.from({ length: 21 }, (_, i) => 25400 + i * 50);
const SPOT = 25893.25;

function side(kind: "CE" | "PE", k: number, i: number) {
  const call = kind === "CE";
  const intrinsic = Math.max(call ? SPOT - k : k - SPOT, 0);
  const ltp = (intrinsic + 95 * Math.exp(-(((k - SPOT) / 420) ** 2)) + 5).toFixed(2);
  const oi = Math.round((call ? 52000 : 48000) * 65 * Math.exp(-(((k - (call ? 26100 : 25750)) / 330) ** 2))) + 6500 * (i % 3);
  return {
    token: String((call ? 1000 : 2000) + i),
    symbol: `NIFTY08DEC26${k}${kind}`,
    ltp,
    prev: (Number(ltp) * 0.95).toFixed(2),
    change_pct: "5.26",
    oi,
    volume: 1000,
    bid: (Number(ltp) - 0.05).toFixed(2),
    ask: (Number(ltp) + 0.05).toFixed(2),
    iv: 11.5 + Math.abs(k - SPOT) / 400,
    delta: call ? 0.5 - (k - SPOT) / 1200 : -0.5 - (k - SPOT) / 1200,
    gamma: 0.0004,
    theta: -14.2,
    vega: 11.8,
  };
}

export function fnoLive(url: URL) {
  const depthToken = url.searchParams.get("depth");
  const expiry = url.searchParams.get("expiry") ?? "2026-12-08";
  return {
    underlying: "NIFTY",
    label: "Nifty 50",
    index_token: "99926000",
    time_ist: "13:20:05",
    spot: { ltp: "25893.25", prev: "25780.40", change: "112.85", change_pct: "0.44" },
    future: { ltp: "25979.65", prev: "25870.00", change: "109.65", change_pct: "0.42", symbol: "NIFTY29DEC26FUT", expiry: "2026-12-29", basis: "86.40" },
    vix: { ltp: "15.80", prev: "15.42", change: "0.38", change_pct: "2.46" },
    lot_size: 65,
    strike_step: "50.00",
    expiries: [
      { date: "2026-12-08", days: 6, monthly: false },
      { date: "2026-12-15", days: 13, monthly: false },
      { date: "2026-12-29", days: 27, monthly: true },
    ],
    expiry,
    rows: STRIKES.map((k, i) => ({ strike: `${k}.00`, ce: side("CE", k, i), pe: side("PE", k, i) })),
    atm: "25900.00",
    pcr: "0.94",
    max_pain: "25900.00",
    support: "25750.00",
    resistance: "26100.00",
    straddle: "203.40",
    atm_iv: 11.52,
    timing: { db_ms: 4, angel_ms: 180, calc_ms: 12 },
    depth: depthToken
      ? {
          token: depthToken,
          buy: [
            { price: "101.50", qty: 650, orders: 3 },
            { price: "101.45", qty: 1300, orders: 5 },
          ],
          sell: [
            { price: "101.60", qty: 325, orders: 1 },
            { price: "101.65", qty: 975, orders: 4 },
          ],
        }
      : null,
  };
}

export function fnoPrevOi() {
  return { available: true, oi: { "1010": 2900000, "2010": 3400000 } };
}

export function fnoChart(url: URL) {
  const token = url.searchParams.get("contract") ?? "99926000";
  const index = token === "99926000";
  const start = 1764647100; // 2 Dec 2026 09:15 IST
  let p = index ? 25812 : 90;
  const candles = Array.from({ length: 50 }, (_, i) => {
    const o = p;
    const c = p + (index ? 1 : 0.04) * (((i * 37) % 23) - 10);
    p = c;
    const step = index ? 6 : 0.5;
    return { t: start + i * 300, o: o.toFixed(2), h: (Math.max(o, c) + step).toFixed(2), l: (Math.min(o, c) - step).toFixed(2), c: c.toFixed(2), v: index ? 0 : 5000 + i * 40 };
  });
  return {
    token,
    kind: index ? "INDEX" : Number(token) >= 2000 ? "PE" : "CE",
    candles,
    oi: index ? [] : candles.map((c, i) => ({ t: c.t, v: 3000000 + i * 8000 })),
    greeks: index ? [] : candles.map((c, i) => ({ t: c.t, iv: 11 + i / 50, delta: 0.52, theta: -14 })),
  };
}
