import { describe, expect, it } from "vitest";

import { filterStrategies, formFromRequest, fromParams, initialForm, withSuggestedRisk, toRequest, trailOf, validate, withStrategy } from "@/lib/backtest/form";
import type { BacktestOptions, Strategy } from "@/lib/backtest/types";

const OPTIONS: BacktestOptions = {
  brokers: [{ id: "angel_one", name: "Angel One" }],
  default_broker: "angel_one",
  periods: ["1Y", "3Y", "5Y", "10Y", "15Y", "max", "custom"],
  timeframes: ["1D", "1W", "1h", "15m"],
  capital: "100000",
  slippage_pct: "0.05",
  stop_loss: { kind: "pct", value: 4, atr_period: 14 },
  target: { kind: "pct", value: 10, atr_period: 14 },
  trailing: { kind: "atr", value: 3, atr_period: 14, activation_pct: 5, basis: "high" },
  breakeven: { trigger_pct: 3, plus_charges: false },
  my_broker: null,
};

function strategy(over: Partial<Strategy> = {}): Strategy {
  return {
    id: "ema-20-50-cross",
    name: "EMA 20/50 crossover",
    description: "Buy when EMA 20 crosses above EMA 50",
    category: "trend",
    side: "long",
    timeframes: ["1D", "1W"],
    stop_loss: null,
    target: null,
    trailing: null,
    breakeven: null,
    entry: { op: "gt", left: { kind: "price", field: "close" }, right: { kind: "value", value: 1 } },
    exit: { op: "lt", left: { kind: "price", field: "close" }, right: { kind: "value", value: 1 } },
    ...over,
  };
}

describe("backtest form", () => {
  it("starts with 1 lakh, no compounding and every risk rule off", () => {
    const f = initialForm(strategy(), OPTIONS);
    expect(f.capital).toBe("100000");
    expect(f.compounding).toBe(false);
    expect(f.stopLoss).toEqual({ on: false, value: OPTIONS.stop_loss, fromStrategy: false });
    expect([f.target.on, f.trailing.on, f.breakeven.on]).toEqual([false, false, false]);
  });

  it("never switches on the strategy's own risk by itself; it only prefills it", () => {
    const own = { kind: "pct" as const, value: 1, activation_pct: 1 };
    const f = initialForm(strategy({ trailing: own, stop_loss: { kind: "pct", value: 1 } }), OPTIONS);
    expect(f.trailing).toEqual({ on: false, value: own, fromStrategy: true });
    expect(f.stopLoss.value.value).toBe(1);
    const req = toRequest(f);
    expect([req.stop_loss, req.target, req.trailing]).toEqual([null, null, null]);
    // "Run again with them" turns on only what the strategy suggests
    const used = withSuggestedRisk(f);
    expect([used.stopLoss.on, used.trailing.on, used.target.on]).toEqual([true, true, false]);
  });

  it("switching strategy keeps money settings and fixes the timeframe", () => {
    const f = { ...initialForm(strategy(), OPTIONS), capital: "50000", timeframe: "1W" as const };
    const next = withStrategy(f, strategy({ id: "orb-15-long", timeframes: ["15m"] }), OPTIONS);
    expect(next.capital).toBe("50000");
    expect(next.timeframe).toBe("15m");
    expect(next.strategyId).toBe("orb-15-long");
  });

  it("sends explicit risk fields (off = null)", () => {
    const f = initialForm(strategy(), OPTIONS);
    const req = toRequest({ ...f, stopLoss: { ...f.stopLoss, on: true }, symbol: " infy " });
    expect(req.symbol).toBe("INFY");
    expect(req.stop_loss).toEqual(OPTIONS.stop_loss);
    expect(req.target).toBeNull();
    expect(req.breakeven).toBeNull();
    expect(req.start).toBeUndefined();
    expect(req.sizing).toEqual({ mode: "all_in", value: "100", compounding: false });
  });

  it("custom period sends dates", () => {
    const f = { ...initialForm(strategy(), OPTIONS), period: "custom" as const, start: "2020-01-01", end: "2022-12-31" };
    const req = toRequest(f);
    expect(req.start).toBe("2020-01-01T00:00:00");
    expect(req.end).toBe("2022-12-31T00:00:00");
  });

  it("validates", () => {
    const f = initialForm(strategy(), OPTIONS);
    expect(validate(f)).toBeNull();
    expect(validate({ ...f, capital: "0" })).toMatch(/Capital/);
    expect(validate({ ...f, sizingMode: "pct_capital", sizingValue: "120" })).toMatch(/100/);
    expect(validate({ ...f, sizingMode: "risk", sizingValue: "1", stopLoss: { ...f.stopLoss, on: false } })).toMatch(/stop-loss/);
    expect(validate({ ...f, sizingMode: "fixed_qty", sizingValue: "2.5" })).toMatch(/whole/);
    expect(validate({ ...f, period: "custom", start: "2023-01-01", end: "2022-01-01" })).toMatch(/before/);
    expect(validate({ ...f, symbol: " " })).toMatch(/stock/);
    expect(validate({ ...f, slab: "70" })).toMatch(/slab/);
    expect(toRequest(f).slab_pct).toBe("30");
  });

  it("filters strategies", () => {
    const list = [strategy(), strategy({ id: "rsi-30-70", name: "RSI 30/70 reversal", category: "mean_reversion", description: "" })];
    expect(filterStrategies(list, "rsi", "all").map((s) => s.id)).toEqual(["rsi-30-70"]);
    expect(filterStrategies(list, "", "trend").map((s) => s.id)).toEqual(["ema-20-50-cross"]);
    expect(filterStrategies(list, "ema 50", "all")).toHaveLength(1);
  });

  it("makes a default rule for each trailing kind", () => {
    for (const k of ["pct", "points", "atr", "indicator_exit", "indicator_level", "step"] as const) {
      expect(trailOf(k).kind).toBe(k);
    }
  });

  it("takes settings from the URL and ignores what the strategy cannot run", () => {
    const base = initialForm(strategy(), OPTIONS);
    const f = fromParams(base, strategy(), new URLSearchParams("timeframe=1W&period=10Y&capital=500000&broker=zerodha&slab=20&train=1"));
    expect([f.timeframe, f.period, f.capital, f.broker, f.slab, f.trainTest]).toEqual(["1W", "10Y", "500000", "zerodha", "20", true]);
    const bad = fromParams(base, strategy(), new URLSearchParams("timeframe=15m&period=99Y"));
    expect([bad.timeframe, bad.period]).toEqual(["1D", "5Y"]);
  });

  it("rebuilds the form from a saved run's request", () => {
    const f = { ...initialForm(strategy(), OPTIONS), capital: "250000", period: "custom" as const, start: "2020-01-01", end: "2024-12-31", trainTest: true };
    const withStop = { ...f, stopLoss: { ...f.stopLoss, on: true, value: { kind: "pct" as const, value: 6 } } };
    const back = formFromRequest(toRequest(withStop), strategy(), OPTIONS);
    expect(back).toEqual({ ...withStop, symbol: "RELIANCE" });
    const mine = formFromRequest({ ...toRequest(f), broker: { id: "my" } as unknown as string }, strategy(), OPTIONS);
    expect(mine.broker).toBe("my");
  });
});
