import { describe, expect, it } from "vitest";

import {
  checkValue,
  curvePath,
  fmtR,
  revealed,
  skipLabel,
  verdict,
  years,
  type BtTrade,
  type SimCall,
  type StrategyCard,
} from "./strategies";

const trade = (over: Partial<BtTrade> = {}): BtTrade => ({
  day: "2025-03-04",
  side: "CE",
  strike: 22500,
  reason: "",
  stop: "22450",
  target: "22600",
  entry_ts: 100,
  entry: "120",
  exit_ts: 200,
  exit: "150",
  exit_kind: "TARGET",
  lots: 1,
  qty: 75,
  risk: "2000",
  charges: "60",
  pnl: "2190",
  r: "1.1",
  expiry_day: false,
  source: "bhav",
  ...over,
});

describe("strategies", () => {
  it("formats R with a sign", () => {
    expect(fmtR("1.916")).toBe("+1.92R");
    expect(fmtR("-1.05")).toBe("-1.05R");
    expect(fmtR(0)).toBe("0.00R");
  });

  it("reveals a call only after its entry, its outcome only after its exit", () => {
    const calls: SimCall[] = [
      { ...trade(), strategy: "orb", name: "ORB" },
      { ...trade({ entry_ts: 300, exit_ts: 400 }), strategy: "sweep", name: "Sweep" },
    ];
    expect(revealed(calls, 50)).toEqual([]);
    const at150 = revealed(calls, 150);
    expect(at150.map((c) => [c.strategy, c.done])).toEqual([["orb", false]]);
    expect(revealed(calls, 350).map((c) => c.done)).toEqual([true, false]);
  });

  it("lists years newest first", () => {
    expect(years([trade({ day: "2023-01-02" }), trade(), trade({ day: "2025-12-01" })])).toEqual([
      "2025",
      "2023",
    ]);
  });

  it("labels skips and verdicts", () => {
    expect(skipLabel("too_risky")).toContain("1.5%");
    expect(skipLabel("other")).toBe("other");
    const base = { status: "ok", passed: true } as StrategyCard;
    expect(verdict(base).tone).toBe("pass");
    expect(verdict({ ...base, passed: false }).label).toBe("FAIL");
    expect(verdict({ ...base, status: "not_run" }).tone).toBe("idle");
    expect(verdict({ ...base, status: "outdated" }).label).toContain("test again");
  });

  it("formats check values and draws the curve", () => {
    expect(checkValue("Rs 281510.47")).toBe("+₹2,81,510");
    expect(checkValue("Rs -4000")).toBe("-₹4,000");
    expect(checkValue("0.15R")).toBe("0.15R");
    const c = curvePath([0, 2, -2], 100, 40, 0);
    expect(c.d).toBe("M0.0,20.0 L50.0,0.0 L100.0,40.0");
    expect(c.zero).toBe(20);
    expect(curvePath([0], 100, 40).d).toBe("");
  });
});
