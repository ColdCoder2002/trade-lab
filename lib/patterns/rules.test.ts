import { describe, expect, it } from "vitest";

import { DEFAULT_SETUP, describeRules, STOP_KINDS, STOP_LABEL, STOP_VALUES, TARGET_KINDS, TARGET_LABEL, TARGET_VALUES, unit } from "@/lib/patterns/rules";

const base = { ...DEFAULT_SETUP, symbol: "RELIANCE" };

describe("pattern trade rules", () => {
  it("labels every kind and defaults to the first value choice", () => {
    for (const k of STOP_KINDS) expect(STOP_LABEL[k]).toBeTruthy();
    for (const k of TARGET_KINDS) expect(TARGET_LABEL[k]).toBeTruthy();
    expect(STOP_VALUES.atr?.[0]).toBe(DEFAULT_SETUP.sl_value);
    expect(TARGET_VALUES.rr?.[0]).toBe(DEFAULT_SETUP.target_value);
    expect(unit("rr")).toBe("R");
    expect(unit("pct")).toBe("%");
  });

  it("describes the default rule in plain words", () => {
    const d = describeRules(base);
    expect(d).toContain("next candle's open");
    expect(d).toContain("0.1 ATR buffer");
    expect(d).toContain("target 2 × the risk");
    expect(d).toContain("after 10 days");
    expect(d).toContain("1% of ₹1,00,000");
    expect(d).toContain("more than 3 ATR");
  });

  it("covers breakeven, fixed stops and the R target without a stop", () => {
    expect(describeRules({ ...base, breakeven: true })).toContain("moves to the entry");
    const pct = describeRules({ ...base, sl: "pct", sl_value: 5, target: "pct", target_value: 8 });
    expect(pct).toContain("stop 5% from the entry");
    expect(pct).toContain("target 8%");
    expect(pct).not.toContain("3 ATR away are skipped");
    const none = describeRules({ ...base, sl: "none", breakeven: true });
    expect(none).toContain("needs a stop");
    expect(none).not.toContain("moves to the entry");
    expect(none).toContain("₹1,00,000 a trade");
  });
});
