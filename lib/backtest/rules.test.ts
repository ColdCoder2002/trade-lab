import { describe, expect, it } from "vitest";

import { describeRule } from "@/lib/backtest/rules";
import type { Compare, Operand, Rule } from "@/lib/backtest/types";

const close: Operand = { kind: "price", field: "close" };
const ema = (period: number): Operand => ({ kind: "ind", name: "ema", params: { period }, output: "value", source: "close" });
const cross: Compare = { op: "crosses_above", left: ema(9), right: ema(21) };
const above: Compare = { op: "gt", left: close, right: ema(200) };
const labels = { ema: "EMA", macd: "MACD", sma: "SMA" };

describe("describe rules", () => {
  it("reads like a sentence", () => {
    expect(describeRule(cross, labels)).toBe("EMA(9) crosses above EMA(21)");
    expect(describeRule({ all: [cross, above] }, labels)).toBe("EMA(9) crosses above EMA(21) AND Close > EMA(200)");
  });

  it("shows outputs, sources, shifts, factors and times", () => {
    const macd: Operand = { kind: "ind", name: "macd", params: { fast: 12, slow: 26, signal: 9 }, output: "signal" };
    expect(describeRule({ op: "gt", left: macd, right: { kind: "value", value: 0 } }, labels)).toBe("MACD(12, 26, 9) signal > 0");
    const vol: Operand = { kind: "ind", name: "sma", params: { period: 20 }, source: "volume", factor: 1.5 };
    expect(describeRule({ op: "gt", left: { kind: "price", field: "volume" }, right: vol }, labels)).toBe(
      "Volume > 1.5 × SMA(20) of volume",
    );
    expect(describeRule({ op: "lt", left: close, right: { kind: "price", field: "high", shift: 1 } }, labels)).toBe(
      "Close < High (1 bar ago)",
    );
    expect(describeRule({ op: "lte", left: { kind: "price", field: "time" }, right: { kind: "value", value: 930 } })).toBe(
      "Time ≤ 09:30",
    );
  });

  it("brackets nested groups", () => {
    const r: Rule = { any: [cross, { all: [above, cross] }] };
    expect(describeRule(r, labels)).toContain("OR (Close > EMA(200) AND");
    expect(describeRule({ not: above }, labels)).toBe("NOT (Close > EMA(200))");
  });
});

describe("pattern rules", () => {
  it("names the candle", () => {
    expect(describeRule({ pattern: "bullish_engulfing" })).toBe("Bullish Engulfing candle");
    expect(describeRule({ any: [{ pattern: "hammer", within: 3 }, { pattern: "morning_star" }] })).toBe("Hammer candle in the last 3 candles OR Morning Star candle");
  });
});
