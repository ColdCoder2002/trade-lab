import { describe, expect, it } from "vitest";

import { checkExits, clampLots, exitPnl, levelFromPrice, levelToPrice, oiBar, oiMax, orderValue, parseColumns, strikePcr, toggleColumn, trailOther, trailPoints } from "./chain-view";
import type { ChainRow, OptionSide } from "./live";

const side = (token: string, oi: number): OptionSide => ({
  token,
  symbol: token,
  ltp: "10",
  prev: "10",
  change_pct: null,
  oi,
  volume: 0,
  bid: null,
  ask: null,
  iv: null,
  delta: null,
  gamma: null,
  theta: null,
  vega: null,
});

describe("oiBar", () => {
  it("splits today's new OI from yesterday's", () => {
    const prev = { available: true, oi: { a: 60 } };
    expect(oiBar(side("a", 100), prev, 200)).toEqual({ base: 0.3, added: 0.2, cut: 0 });
  });

  it("shows OI closed today as a hollow part", () => {
    const prev = { available: true, oi: { a: 150 } };
    expect(oiBar(side("a", 100), prev, 200)).toEqual({ base: 0.5, added: 0, cut: 0.25 });
  });

  it("is a plain bar without yesterday's OI", () => {
    expect(oiBar(side("a", 50), undefined, 200)).toEqual({ base: 0.25, added: 0, cut: 0 });
    expect(oiBar(null, undefined, 200)).toEqual({ base: 0, added: 0, cut: 0 });
  });
});

describe("oiMax and strikePcr", () => {
  const rows: ChainRow[] = [{ strike: "100", ce: side("c", 40), pe: side("p", 60) }];
  it("counts yesterday's OI in the scale", () => {
    expect(oiMax(rows, { available: true, oi: { c: 90 } })).toBe(90);
    expect(oiMax(rows, undefined)).toBe(60);
  });
  it("divides put OI by call OI", () => {
    expect(strikePcr(rows[0])).toBe(1.5);
    expect(strikePcr({ strike: "1", ce: null, pe: side("p", 5) })).toBeNull();
  });
});

describe("columns", () => {
  it("keeps the fixed order and drops unknown keys", () => {
    expect(parseColumns('["iv","oi","zzz"]')).toEqual(["oi", "iv"]);
    expect(parseColumns("not json")).toEqual(["oi"]);
    expect(parseColumns(null)).toEqual(["oi"]);
  });
  it("toggles a column on and off", () => {
    expect(toggleColumn(["oi"], "vol")).toEqual(["oi", "vol"]);
    expect(toggleColumn(["oi", "vol"], "oi")).toEqual(["vol"]);
  });
});

describe("order value", () => {
  it("multiplies price, lots and lot size", () => {
    expect(orderValue(120.5, 2, 75)).toBe(18075);
  });
  it("keeps lots between 1 and the limit", () => {
    expect(clampLots(0)).toBe(1);
    expect(clampLots(2.7)).toBe(2);
    expect(clampLots(1e9)).toBe(100);
    expect(clampLots(Number.NaN)).toBe(1);
  });
});

describe("exits", () => {
  const none = { sl: null, target: null, trail: null };
  it("accepts a buy with stop below and target above", () => {
    expect(checkExits("buy", 100, { sl: 90, target: 120, trail: 5 })).toEqual([]);
    expect(checkExits("buy", 100, none)).toEqual([]);
  });
  it("rejects stops and targets on the wrong side", () => {
    expect(checkExits("buy", 100, { ...none, sl: 105 })).toEqual(["Stop loss must be below 100.00."]);
    expect(checkExits("buy", 100, { ...none, target: 95 })).toEqual(["Target must be above 100.00."]);
    expect(checkExits("sell", 100, { ...none, sl: 95 })).toEqual(["Stop loss must be above 100.00."]);
    expect(checkExits("sell", 100, { ...none, target: 0 })).toEqual(["Target must be below 100.00 and above 0."]);
  });
  it("needs a stop loss for trailing", () => {
    expect(checkExits("buy", 100, { ...none, trail: 5 })).toEqual(["Trailing needs a stop loss."]);
    expect(checkExits("buy", 100, { sl: 90, target: null, trail: 0 })).toEqual(["Trailing step must be above 0."]);
  });
  it("works out the rupees at an exit", () => {
    expect(exitPnl("buy", 100, 90, 65)).toBe(-650);
    expect(exitPnl("sell", 100, 90, 65)).toBe(650);
  });
});

describe("trailing step units", () => {
  it("turns rupees for the position into premium points", () => {
    expect(trailPoints(650, "rs", 130)).toBe(5);
    expect(trailPoints(5, "pts", 130)).toBe(5);
  });
  it("shows the step in the other unit", () => {
    expect(trailOther(5, "pts", 65)).toBe(325);
    expect(trailOther(325, "rs", 65)).toBe(5);
  });
});

describe("stop / target in price, points or rupees", () => {
  // bought 4 lots of 65 (260) at 63.90
  const long = { avg: 63.9, qty: 260 };
  it("turns points and rupees into the price level", () => {
    expect(levelToPrice(52, "price", "stop", true, long.avg, long.qty)).toBe(52);
    expect(levelToPrice(10, "pts", "stop", true, long.avg, long.qty)).toBe(53.9);
    expect(levelToPrice(2600, "rs", "stop", true, long.avg, long.qty)).toBe(53.9); // 2600 / 260 = 10 pts
    expect(levelToPrice(20, "pts", "target", true, long.avg, long.qty)).toBe(83.9);
    expect(levelToPrice(3, "pts", "stop", true, 63.92, 260)).toBe(60.9); // on the 0.05 tick
  });
  it("puts a short's stop above and its target below the entry", () => {
    expect(levelToPrice(10, "pts", "stop", false, 100, 65)).toBe(110);
    expect(levelToPrice(650, "rs", "target", false, 100, 65)).toBe(90);
  });
  it("shows a price level in the other units", () => {
    expect(levelFromPrice(53.9, "pts", "stop", true, long.avg, long.qty)).toBe(10);
    expect(levelFromPrice(53.9, "rs", "stop", true, long.avg, long.qty)).toBe(2600);
    expect(levelFromPrice(83.9, "pts", "target", true, long.avg, long.qty)).toBe(20);
    expect(levelFromPrice(110, "pts", "stop", false, 100, 65)).toBe(10);
  });
});
