import { describe, expect, it } from "vitest";

import {
  checkValue,
  curvePath,
  dayTypeRows,
  fmtR,
  leaderboard,
  tierTone,
  revealed,
  skipLabel,
  yearPnl,
  years,
  type BtSummary,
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

  it("adds up each year's P&L", () => {
    const got = yearPnl([trade(), trade({ pnl: "-500.25" }), trade({ day: "2024-06-01", pnl: "100" })]);
    expect(got["2025"]).toBeCloseTo(1689.75);
    expect(got["2024"]).toBe(100);
  });

  it("lists the day-type groups in order and marks empty ones", () => {
    const sum = (trades: number): BtSummary => ({
      trades,
      wins: 0,
      win_rate: "0",
      avg_r: "0.10",
      profit_factor: null,
      pnl: "100",
      charges: "0",
      max_dd_r: "0",
    });
    const card = { by_trend: { range: { train: sum(5), test: sum(3), passed: true, reasons: [] } } } as unknown as StrategyCard;
    const rows = dayTypeRows(card);
    expect(rows.map((r) => r.label)).toEqual(["With the trend", "Against the trend", "Range day", "Before 09:30"]);
    expect(rows.map((r) => r.empty)).toEqual([true, true, false, true]);
    expect(dayTypeRows({} as StrategyCard).every((r) => r.empty)).toBe(true);
  });

  it("labels skips", () => {
    expect(skipLabel("too_risky")).toContain("1.5%");
    expect(skipLabel("other")).toBe("other");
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

describe("leaderboard", () => {
  const sum = (avg: string, trades = 100, pf: string | null = "1.2", dd = "10"): BtSummary => ({
    trades,
    wins: 40,
    win_rate: "40",
    avg_r: avg,
    profit_factor: pf,
    pnl: avg.startsWith("-") ? "-100" : "100",
    charges: "0",
    max_dd_r: dd,
  });
  const c = (key: string, tier: StrategyCard["tier"], avg: string, group = "Trend", trades = 100): StrategyCard =>
    ({ key, name: key, tier, group, test: sum(avg, trades), train: sum("0.1") }) as StrategyCard;
  const items = [
    c("a", "fail", "0.05"),
    c("b", "few", "2.75", "Breakouts", 2),
    c("c", "live", "0.56", "Patterns"),
    c("d", "near", "0.18", "Breakouts"),
    c("e", "untested", "0"),
  ];

  it("ranks by test average, unranked luck and untested last", () => {
    expect(leaderboard(items, "avg").map((r) => [r.c.key, r.rank])).toEqual([
      ["c", 1],
      ["d", 2],
      ["a", 3],
      ["b", null],
      ["e", null],
    ]);
  });

  it("filters by tier and group", () => {
    expect(leaderboard(items, "avg", "Passed").map((r) => r.c.key)).toEqual(["c"]);
    expect(leaderboard(items, "avg", "Close misses").map((r) => r.c.key)).toEqual(["d"]);
    expect(leaderboard(items, "avg", "Breakouts").map((r) => [r.c.key, r.rank])).toEqual([
      ["d", 1],
      ["b", null],
    ]);
  });

  it("tier colours", () => {
    expect([tierTone("live"), tierTone("near"), tierTone("fail")]).toEqual(["up", "am", "z"]);
  });
});
