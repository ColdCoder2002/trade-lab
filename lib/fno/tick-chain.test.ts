import { describe, expect, it } from "vitest";

import type { LiveSnapshot, OptionSide } from "./live";
import { istTime, liveSnapshot, maxPain, ratio2, snapshotTokens } from "./tick-chain";
import type { Tick } from "@/lib/relay/packet";

const NOW = Date.UTC(2026, 11, 10, 5, 30); // 10 Dec 2026, 11:00 IST

const side = (token: string, prev: string): OptionSide => ({
  token,
  symbol: `N${token}`,
  ltp: prev,
  prev,
  change_pct: "0.00",
  oi: 0,
  volume: 0,
  bid: null,
  ask: null,
  iv: null,
  delta: null,
  gamma: null,
  theta: null,
  vega: null,
});

const snap: LiveSnapshot = {
  underlying: "NIFTY",
  label: "Nifty 50",
  index_token: "99926000",
  vix_token: "99926017",
  rate: 0.065,
  time_ist: "10:59:00",
  spot: { ltp: "25880.00", prev: "25800.00", change: "80.00", change_pct: "0.31" },
  future: { ltp: "25950.00", prev: "25870.00", change: "80.00", change_pct: "0.31", symbol: "NIFTYFUT", expiry: "2026-12-29", basis: "70.00", token: "901" },
  vix: { ltp: "15.00", prev: "15.40", change: "-0.40", change_pct: "-2.60" },
  lot_size: 65,
  strike_step: "50",
  expiries: [{ date: "2026-12-15", days: 5, monthly: false }],
  expiry: "2026-12-15",
  rows: [
    { strike: "25850", ce: side("11", "100"), pe: side("12", "80") },
    { strike: "25900", ce: side("13", "75"), pe: side("14", "95") },
    { strike: "25950", ce: side("15", "55"), pe: side("16", "130") },
  ],
  atm: null,
  pcr: null,
  max_pain: null,
  support: null,
  resistance: null,
  straddle: null,
  atm_iv: null,
  depth: { token: "13", buy: [], sell: [] },
  timing: { db_ms: 0, angel_ms: 0, calc_ms: 0 },
};

const lv = (price: number) => [{ price, qty: 650, orders: 3 }];
const opt = (token: string, ltp: number, oi: number, bid?: number, ask?: number): Tick => ({
  mode: 3,
  exchange: 2,
  token,
  at: 0,
  ltp,
  oi,
  volume: 1000,
  buy: bid ? lv(bid) : [],
  sell: ask ? lv(ask) : [],
});
const TICKS: Record<string, Tick> = {
  "1:99926000": { mode: 3, exchange: 1, token: "99926000", at: 0, ltp: 25912.4 },
  "1:99926017": { mode: 3, exchange: 1, token: "99926017", at: 0, ltp: 14.8 },
  "2:901": { mode: 3, exchange: 2, token: "901", at: 0, ltp: 25990 },
  "2:11": opt("11", 120.5, 500000, 120.1, 120.9),
  "2:12": opt("12", 68.2, 900000, 68.0, 68.4),
  "2:13": opt("13", 92.0, 1200000, 91.8, 92.2),
  "2:14": opt("14", 88.6, 800000),
  "2:15": opt("15", 67.3, 1500000, 67.0, 67.6),
  "2:16": opt("16", 115.0, 300000, 114.6, 115.4),
};
const tickOf = (ex: number, token: string) => TICKS[`${ex}:${token}`];

describe("F&O snapshot moved by ticks (same answers as the server)", () => {
  const live = liveSnapshot(snap, tickOf, NOW);

  it("index, VIX and futures with change and basis", () => {
    expect(live.spot).toEqual({ ltp: "25912.40", prev: "25800.00", change: "112.40", change_pct: "0.44" });
    expect(live.vix?.ltp).toBe("14.80");
    expect(live.future).toMatchObject({ ltp: "25990.00", basis: "77.60" });
  });

  // golden values from backend/fno/live/chain.py with the same quotes
  it.each([
    ["25850", "ce", { ltp: "120.50", iv: 5.6, delta: 0.6923, gamma: 0.002031, theta: -9.04, vega: 10.86, change_pct: "20.50" }],
    ["25850", "pe", { ltp: "68.20", iv: 8.6, delta: -0.3705, gamma: 0.001422, theta: -7.95, vega: 11.67, change_pct: "-14.75" }],
    ["25900", "ce", { ltp: "92.00", iv: 5.88, delta: 0.5807, gamma: 0.002152, theta: -9.5, vega: 12.07, change_pct: "22.67" }],
    ["25900", "pe", { ltp: "88.60", iv: 8.59, delta: -0.4435, gamma: 0.001489, theta: -8.04, vega: 12.2, change_pct: "-6.74" }],
    ["25950", "ce", { ltp: "67.30", iv: 6.0, delta: 0.4721, gamma: 0.002148, theta: -9.27, vega: 12.29, change_pct: "22.36" }],
    ["25950", "pe", { ltp: "115.00", iv: 8.76, delta: -0.518, gamma: 0.001472, theta: -7.99, vega: 12.31, change_pct: "-11.54" }],
  ] as const)("%s %s", (strike, s, want) => {
    const row = live.rows.find((r) => r.strike === strike)!;
    expect(row[s]).toMatchObject(want);
  });

  it("summary: ATM, PCR, max pain, support / resistance, straddle, ATM IV", () => {
    expect(live).toMatchObject({ atm: "25900", pcr: "0.62", max_pain: "25900", support: "25850", resistance: "25950", straddle: "180.60", atm_iv: 7.23 });
  });

  it("depth of the focused option from its tick", () => {
    expect(live.depth).toEqual({ token: "13", buy: [{ price: "91.80", qty: 650, orders: 3 }], sell: [{ price: "92.20", qty: 650, orders: 3 }] });
  });

  it("without ticks only the derived numbers are filled in", () => {
    const quiet = liveSnapshot(snap, () => undefined, NOW);
    expect(quiet.spot).toBe(snap.spot);
    expect(quiet.rows[0].ce?.ltp).toBe("100.00");
  });

  it("PCR rounds halves to even like the server", () => {
    expect([ratio2(625, 1000), ratio2(635, 1000), ratio2(2, 3), ratio2(5, 1)]).toEqual(["0.62", "0.64", "0.67", "5.00"]);
  });

  it("max pain: no OI, none", () => {
    expect(maxPain(snap.rows)).toBeNull();
  });

  it("lists index, VIX, futures and every option for the line", () => {
    expect(snapshotTokens(snap)).toEqual([
      [1, "99926000"],
      [1, "99926017"],
      [2, "901"],
      [2, "11"],
      [2, "12"],
      [2, "13"],
      [2, "14"],
      [2, "15"],
      [2, "16"],
    ]);
  });
});

describe("istTime", () => {
  it("formats a tick time in IST", () => {
    expect(istTime(Date.UTC(2026, 11, 10, 5, 56, 58))).toBe("11:26:58");
  });
});
