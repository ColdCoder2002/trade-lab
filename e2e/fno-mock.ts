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

/** Levels at the mock chart's prices (its candles sit near 1,100-1,325). */
export function fnoLevels() {
  return {
    session: "2026-12-11",
    levels: [
      { kind: "PDH", price: "1295.00" },
      { kind: "PDL", price: "1140.00" },
      { kind: "PDC", price: "1170.00" },
      { kind: "ORH", price: "1262.00" },
      { kind: "ORL", price: "1230.00" },
      { kind: "P", price: "1201.70" },
      { kind: "VWAP", price: "1248.40" },
    ],
    cpr: { width_pct: "0.120", narrow: true },
    day: { kind: "TREND_UP", reasons: ["Last 2 closes above the opening range", "Narrow CPR"] },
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

/** A tiny stand-in for the F&O paper wallet: market orders fill at the mock ask, exits at the bid. */
export function fnoPaperMock() {
  type Pos = { token: string; product: string; qty: number; avg: number; stop: string | null; target: string | null };
  const positions: Pos[] = [];
  const orders: Record<string, unknown>[] = [];
  let id = 0;
  const priceOf = (token: string) => {
    const i = Number(token) % 1000;
    return Number(side(Number(token) >= 2000 ? "PE" : "CE", STRIKES[i], i).ltp);
  };
  const strikeOf = (token: string) => STRIKES[Number(token) % 1000];
  const optOf = (token: string) => (Number(token) >= 2000 ? "PE" : "CE");
  const order = (token: string, sideName: string, product: string, qty: number, price: number, role: string) => {
    const o = {
      id: ++id,
      token,
      symbol: `NIFTY08DEC26${strikeOf(token)}${optOf(token)}`,
      opt: optOf(token),
      strike: String(strikeOf(token)),
      expiry: "2026-12-08",
      side: sideName,
      product,
      kind: "MARKET",
      role,
      qty,
      lot_size: 65,
      price: null,
      trigger: null,
      target: null,
      stop: null,
      trail: null,
      status: "FILLED",
      reason: "",
      fill_price: price.toFixed(2),
      fill_ts: 1765185600 + id * 60,
      placed_ts: 1765185600 + id * 60,
      parent_id: null,
    };
    orders.push(o);
    return o;
  };
  const snapshot = () => ({
    wallet: { opening: "500000.00", cash: "493480.00", premium_held: "6500.00", margin_held: "0.00", blocked: "0.00", realized: "0.00", charges: "20.00", resets: 0 },
    today: { realized: "0", charges: "0", trades: 0, wins: 0, stops: 0 },
    positions: positions.map((p) => ({
      token: p.token,
      symbol: "",
      opt: optOf(p.token),
      strike: String(strikeOf(p.token)),
      expiry: "2026-12-08",
      lot_size: 65,
      product: p.product,
      qty: p.qty,
      avg: p.qty ? p.avg.toFixed(2) : null,
      ltp: priceOf(p.token).toFixed(2),
      realized_today: "0",
      charges_today: "0",
      stop: p.stop,
      target: p.target,
      trail: null,
      opened_ts: 1765185600,
    })),
    orders,
    marks: orders.map((o) => ({ token: o.token, opt: o.opt, strike: o.strike, side: o.side, role: o.role, qty: o.qty, price: o.fill_price, ts: o.fill_ts })),
    market_open: true,
    server_ts: 1765185600,
  });
  return {
    sync: snapshot,
    place(body: { token: string; side: string; product: string; lots: number; stop?: string; target?: string }) {
      const price = priceOf(body.token) + (body.side === "buy" ? 0.05 : -0.05);
      const qty = body.lots * 65;
      const o = order(body.token, body.side, body.product, qty, price, "ENTRY");
      positions.push({ token: body.token, product: body.product, qty: body.side === "buy" ? qty : -qty, avg: price, stop: body.stop ?? null, target: body.target ?? null });
      return { order: o, snapshot: snapshot() };
    },
    exit(body: { token: string; product: string }) {
      const p = positions.find((x) => x.token === body.token && x.product === body.product && x.qty);
      if (!p) return null;
      const o = order(p.token, p.qty > 0 ? "sell" : "buy", p.product, Math.abs(p.qty), priceOf(p.token) - 0.05, "EXIT");
      p.qty = 0;
      return { order: o, snapshot: snapshot() };
    },
  };
}
