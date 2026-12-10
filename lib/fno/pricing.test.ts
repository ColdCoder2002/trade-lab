import { describe, expect, it } from "vitest";

import { erfc, greeks, impliedVol, price, yearsTo } from "./pricing";

// Golden values from backend/fno/pricing/bs.py (10 Dec 2026 11:00 IST, expiry 15 Dec, rate 6.5%).
const NOW = Date.UTC(2026, 11, 10, 5, 30);
const T = 0.014212328767123288;
const CASES = [
  { spot: 25900, strike: 26000, vol: 0.12, call: true, price: 113.12968069952876, delta: 0.4216625568324616, gamma: 0.0010558789769623837, theta: -15.89653029107442, vega: 12.079811640924522 },
  { spot: 25900, strike: 25800, vol: 0.13, call: false, price: 105.4158378327993, delta: -0.3756339745490763, gamma: 0.0009451872069749288, theta: -12.927164056203281, vega: 11.714559447010435 },
  { spot: 25900, strike: 27000, vol: 0.2, call: true, price: 11.364553471070167, delta: 0.04514998859695595, gamma: 0.00015390347913778868, theta: -5.863208675714401, vega: 2.934561440327008 },
  { spot: 25900, strike: 24000, vol: 0.25, call: false, price: 1.131775812792128, delta: -0.0046307339418432125, gamma: 1.7493718575478414e-5, theta: -0.9831455791961551, vega: 0.41695282220983904 },
];

describe("Black-Scholes (same as the server)", () => {
  it("erfc matches known values", () => {
    expect(erfc(0)).toBe(1);
    expect(erfc(0.5)).toBeCloseTo(0.4795001221869535, 14);
    expect(erfc(-1)).toBeCloseTo(1.8427007929497148, 14);
    expect(erfc(3)).toBeCloseTo(2.209049699858544e-5, 18);
    expect(erfc(5)).toBeCloseTo(1.5374597944280349e-12, 24);
  });

  it("time to the 15:30 IST expiry", () => {
    expect(yearsTo("2026-12-15", NOW)).toBeCloseTo(T, 15);
    expect(yearsTo("2026-12-01", NOW)).toBeCloseTo(60 / (365 * 24 * 3600), 15); // never zero
  });

  it.each(CASES)("price and Greeks: $strike $call", (c) => {
    expect(price(c.spot, c.strike, T, c.vol, 0.065, c.call)).toBeCloseTo(c.price, 8);
    const g = greeks(c.spot, c.strike, T, c.vol, 0.065, c.call);
    expect(g.delta).toBeCloseTo(c.delta, 10);
    expect(g.gamma).toBeCloseTo(c.gamma, 12);
    expect(g.theta).toBeCloseTo(c.theta, 8);
    expect(g.vega).toBeCloseTo(c.vega, 8);
  });

  it.each(CASES)("implied vol finds the volatility back: $strike", (c) => {
    expect(impliedVol(c.price, c.spot, c.strike, T, 0.065, c.call)).toBeCloseTo(c.vol, 6);
  });

  it("no volatility gives a premium below intrinsic value", () => {
    expect(impliedVol(1, 25900, 25000, T, 0.065, true)).toBeNull();
  });
});
