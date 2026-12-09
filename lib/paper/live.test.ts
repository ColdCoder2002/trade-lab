import { describe, expect, it } from "vitest";

import { liveSnapshot, liveTokens } from "./live";
import type { Snapshot } from "./types";

const snap = {
  funds: {},
  positions: [
    { symbol: "TCS", token: "11536", product: "MIS", qty: -10, avg: "3500.00", ltp: "3490.00", realized: "50.00", unrealized: "100.00", pnl: "150.00", pnl_pct: "0.43" },
    { symbol: "SBIN", token: "3045", product: "MIS", qty: 0, avg: null, ltp: "800.00", realized: "20.00", unrealized: "0", pnl: "20.00", pnl_pct: null },
  ],
  holdings: [
    { symbol: "RELIANCE", token: "2885", qty: 3, avg: "1400.10", ltp: "1450.50", prev_close: "1440.00", invested: "4200.30", value: "4351.50", pnl: "151.20", pnl_pct: "3.60", day_change: "31.50" },
  ],
  mtf: [
    { symbol: "INFY", token: "1594", qty: 4, avg: "1500.00", ltp: "1510.00", invested: "6000.00", own: "1500.00", funded: "4500.00", value: "6040.00", interest: "2.10", pnl: "37.90", pnl_pct: "2.53", day_change: "40.00", days: 3, leverage: "4.00" },
  ],
  orders: [],
  trades: [],
  new_fills: [],
  market_open: true,
  time: 0,
} as unknown as Snapshot;

describe("paper rows between syncs", () => {
  const prices: Record<string, number> = { "11536": 3480.05, "2885": 1460.1, "1594": 1505, "3045": 810 };
  const live = liveSnapshot(snap, (t) => prices[t]);

  it("moves a short position by the price change x qty", () => {
    // short 10: price down 9.95 -> +99.50
    expect(live.positions[0]).toMatchObject({ ltp: "3480.05", unrealized: "199.50", pnl: "249.50", pnl_pct: "0.71" });
    expect(live.positions[1]).toBe(snap.positions[1]); // closed: nothing to move
  });

  it("moves holdings in whole paise", () => {
    // +9.60 x 3 = 28.80
    expect(live.holdings[0]).toMatchObject({ ltp: "1460.10", value: "4380.30", pnl: "180.00", pnl_pct: "4.29", day_change: "60.30" });
  });

  it("moves MTF value and P&L on your own money", () => {
    // -5 x 4 = -20
    expect(live.mtf![0]).toMatchObject({ ltp: "1505.00", value: "6020.00", pnl: "17.90", pnl_pct: "1.19", day_change: "20.00" });
  });

  it("leaves rows alone without a newer price", () => {
    expect(liveSnapshot(snap, () => undefined).holdings[0]).toBe(snap.holdings[0]);
  });

  it("lists the tokens of open rows only", () => {
    expect(liveTokens(snap).sort()).toEqual(["11536", "1594", "2885"]);
  });
});
