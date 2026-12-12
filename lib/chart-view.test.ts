import { describe, expect, it } from "vitest";

import { nextView } from "@/lib/chart-view";

describe("chart view on new candles", () => {
  const before = { key: "NIFTY|FIVE_MINUTE", n: 100, from: 20, to: 102 };
  it("opens a new symbol or timeframe on the latest candles", () => {
    expect(nextView({ ...before, key: "" }, "NIFTY|FIVE_MINUTE", 100)).toEqual({ kind: "latest" });
    expect(nextView(before, "NIFTY|FIFTEEN_MINUTE", 40)).toEqual({ kind: "latest" });
    expect(nextView({ ...before, from: null, to: null }, before.key, 100)).toEqual({ kind: "latest" });
  });
  it("moves with a new candle when the last one was in sight, keeping the width", () => {
    expect(nextView(before, before.key, 101)).toEqual({ kind: "follow", from: 21, to: 103 });
  });
  it("stays where the user scrolled back to", () => {
    expect(nextView({ ...before, from: 30, to: 70 }, before.key, 101)).toEqual({ kind: "stay" });
  });
});
