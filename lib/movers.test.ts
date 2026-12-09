import { describe, expect, it } from "vitest";

import { isTab, isUniverse, pick, universeLabel, volume, type Mover } from "@/lib/movers";

const m = (symbol: string, change_pct: string, vol = 0, ltp = "100", high52: string | null = null, low52: string | null = null): Mover => ({ symbol, name: symbol, industry: "", token: "", ltp, prev_close: "100", change: "0", change_pct, volume: vol, high52, low52 });

describe("movers", () => {
  const rows = [m("A", "2.5", 10), m("B", "-1.2", 500), m("C", "0", 0), m("D", "4.1", 30, "199", "200", "120"), m("E", "-3", 5, "50.2", "90", "50")];

  it("gainers and losers best first, flat stocks in neither", () => {
    expect(pick(rows, "gainers").map((x) => x.symbol)).toEqual(["D", "A"]);
    expect(pick(rows, "losers").map((x) => x.symbol)).toEqual(["E", "B"]);
  });

  it("top by volume and 52-week extremes within 1%", () => {
    expect(pick(rows, "volume").map((x) => x.symbol)).toEqual(["B", "D", "A", "E"]);
    expect(pick(rows, "high52").map((x) => x.symbol)).toEqual(["D"]);
    expect(pick(rows, "low52").map((x) => x.symbol)).toEqual(["E"]);
  });

  it("labels and guards", () => {
    expect(universeLabel("mid")).toBe("Mid cap");
    expect(isUniverse("small")).toBe(true);
    expect(isUniverse("giant")).toBe(false);
    expect(isTab("volume")).toBe(true);
    expect(isTab(null)).toBe(false);
    expect(volume(1234567)).toBe("12,34,567");
  });
});
