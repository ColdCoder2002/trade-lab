import { describe, expect, it } from "vitest";

import { snapMarks, tradeMarks } from "@/lib/fno/marks";

const S = [1000, 1300, 1600];

describe("snapMarks", () => {
  it("puts each fill on the candle it happened in, in time order", () => {
    const got = snapMarks(S, [
      { ts: 1650, side: "sell", text: "S" },
      { ts: 1299, side: "buy", text: "B" },
      { ts: 900, side: "buy", text: "early" },
    ]);
    expect(got.map((m) => [m.at, m.text])).toEqual([
      [1000, "B"],
      [1600, "S"],
    ]);
  });

  it("returns nothing without candles", () => {
    expect(snapMarks([], [{ ts: 1, side: "buy", text: "B" }])).toEqual([]);
  });
});

describe("tradeMarks", () => {
  it("keeps one option's fills when a token is given", () => {
    const marks = [
      { token: "1", opt: "CE" as const, strike: "25900", side: "buy" as const, role: "ENTRY" as const, qty: 65, price: "100.5", ts: 5 },
      { token: "2", opt: "PE" as const, strike: "25800", side: "sell" as const, role: "STOP" as const, qty: 65, price: "80", ts: 6 },
    ];
    expect(tradeMarks(marks, "2")).toEqual([{ ts: 6, side: "sell", text: "S 80.00" }]);
    expect(tradeMarks(marks).map((m) => m.text)).toEqual(["B 25,900 CE", "S 25,800 PE"]);
  });
});
