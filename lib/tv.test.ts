import { describe, expect, it } from "vitest";

import { tradingViewSymbol } from "@/lib/tv";

describe("tradingViewSymbol", () => {
  it("maps indices to TradingView names", () => {
    expect(tradingViewSymbol("NIFTY50", "INDEX")).toBe("NSE:NIFTY");
    expect(tradingViewSymbol("NIFTYIT", "INDEX")).toBe("NSE:CNXIT");
  });

  it("prefixes stocks and cleans special characters", () => {
    expect(tradingViewSymbol("RELIANCE", "EQ")).toBe("NSE:RELIANCE");
    expect(tradingViewSymbol("M&M", "EQ")).toBe("NSE:M_M");
    expect(tradingViewSymbol("BAJAJ-AUTO", "EQ")).toBe("NSE:BAJAJ_AUTO");
  });
});
