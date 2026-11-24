import { describe, expect, it } from "vitest";

import {
  describeRule,
  draftProblem,
  draftToStrategy,
  emptyDraft,
  fromGroup,
  slug,
  strategyToDraft,
  toGroup,
} from "@/lib/backtest/rules";
import type { Compare, Operand, Rule, Strategy } from "@/lib/backtest/types";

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

describe("builder groups", () => {
  it("flattens AND inside AND, rejects AND inside OR", () => {
    expect(toGroup(cross)).toEqual({ join: "all", conds: [cross] });
    expect(toGroup({ all: [cross, { all: [above, above] }] })?.conds).toHaveLength(3);
    expect(toGroup({ any: [cross, { all: [above, cross] }] })).toBeNull();
    expect(toGroup({ not: cross })).toBeNull();
    expect(fromGroup({ join: "any", conds: [cross, above] })).toEqual({ any: [cross, above] });
    expect(fromGroup({ join: "all", conds: [cross] })).toEqual(cross);
  });

  it("round-trips a strategy through a draft", () => {
    const s: Strategy = {
      id: "ema-9-21-cross", name: "EMA 9/21", description: "x", category: "trend", side: "long", timeframes: ["1D"],
      entry: cross, exit: { op: "crosses_below", left: ema(9), right: ema(21) },
      stop_loss: null, target: null, trailing: null, breakeven: null,
    };
    const d = strategyToDraft(s, true);
    expect(d?.name).toBe("My EMA 9/21");
    expect(d?.id).toBe("my-ema-9-21-cross");
    const back = draftToStrategy(d!);
    expect(back.category).toBe("custom");
    expect(back.entry).toEqual(cross);
  });

  it("checks drafts", () => {
    const d = emptyDraft();
    expect(draftProblem(d)).toBeNull();
    expect(draftProblem({ ...d, name: " " })).toMatch(/name/);
    expect(draftProblem({ ...d, side: "short" })).toMatch(/1h/);
    expect(draftProblem({ ...d, timeframes: [] })).toMatch(/timeframe/);
    const bad: Compare = { op: "gt", left: { kind: "value", value: 1 }, right: { kind: "value", value: 2 } };
    expect(draftProblem({ ...d, entry: { join: "all", conds: [bad] } })).toMatch(/price or an indicator/);
  });

  it("makes ids", () => {
    expect(slug("My RSI + EMA idea!")).toBe("my-rsi-ema-idea");
    expect(slug("a")).toBe("custom-a");
  });
});
