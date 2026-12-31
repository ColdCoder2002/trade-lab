import { describe, expect, it } from "vitest";

import {
  checkNeed,
  checkValue,
  fmtR,
  leaderboard,
  lostYears,
  periods,
  revealed,
  shortMoney,
  sorts,
  testYears,
  tierTone,
  type BtSummary,
  type BtTrade,
  type SimCall,
  type StrategyCard, yearSize,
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

  it("groups trades by year and by month, oldest first", () => {
    const all = [trade(), trade({ day: "2025-03-20", pnl: "-500.25" }), trade({ day: "2025-12-01" }), trade({ day: "2024-06-01", pnl: "100" })];
    const years = periods(all, 4);
    expect(years.map((y) => [y.key, y.trades.length, y.won])).toEqual([
      ["2024", 1, 1],
      ["2025", 3, 2],
    ]);
    expect(years[1]!.pnl).toBeCloseTo(3879.75);
    expect(periods(years[1]!.trades, 7).map((m) => [m.key, m.trades.length])).toEqual([
      ["2025-03", 2],
      ["2025-12", 1],
    ]);
    expect(periods([], 4)).toEqual([]);
  });

  it("formats check values, needs and short money", () => {
    expect(checkValue("Rs 281510.47")).toBe("+₹2,81,510");
    expect(checkValue("Rs -4000")).toBe("-₹4,000");
    expect(checkValue("0.15R")).toBe("0.15R");
    expect([checkNeed("> 0"), checkNeed(">= 40"), checkNeed("<= 12R")]).toEqual(["a profit", "at least 40", "at most 12R"]);
    expect([shortMoney(114900), shortMoney(-11600), shortMoney(0)]).toEqual(["+₹1.15L", "−₹11.6k", "₹0"]);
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

  it("filters by result, switches and type", () => {
    const keys = (...a: Parameters<typeof leaderboard>) => leaderboard(...a).map((r) => r.c.key);
    expect(keys(items, "avg", "Passed")).toEqual(["c"]);
    expect(keys(items, "avg", "Close miss")).toEqual(["d"]);
    expect(leaderboard(items, "avg", "All", "Breakouts").map((r) => [r.c.key, r.rank])).toEqual([
      ["d", 1],
      ["b", null],
    ]);
    const on = items.map((x) => ({ ...x, auto: x.key === "a", alerts: x.key === "c" }));
    expect(keys(on, "avg", "Alert or buy on")).toEqual(["c", "a"]);
    expect(keys(on, "avg", "Alert or buy on", "Breakouts")).toEqual([]);
  });

  it("sorts by the smallest fall in R, or by one year's profit; without a trade that year last", () => {
    const fall = (x: StrategyCard, dd: string) => ({ ...x, test: { ...x.test!, max_dd_r: dd } });
    expect(leaderboard([fall(items[0]!, "9"), fall(items[3]!, "3")], "fall").map((r) => r.c.key)).toEqual(["d", "a"]);
    const year = (x: StrategyCard, y: Record<string, string>) => ({ ...x, years: Object.fromEntries(Object.entries(y).map(([k, pnl]) => [k, { pnl }])) }) as unknown as StrategyCard;
    const some = [year(items[0]!, { 2026: "500" }), year(items[2]!, { 2026: "-20", 2027: "10" }), year(items[3]!, { 2025: "9" })];
    expect(leaderboard(some, "pnl-2026").map((r) => r.c.key)).toEqual(["a", "c", "d"]);
    expect(some.map(lostYears)).toEqual(["", "2026", ""]);
    expect(lostYears(year(items[0]!, { 2025: "-1", 2026: "-2", 2027: "-3" }))).toBe("2025, 2026 and 2027");
    expect(testYears(some)).toEqual(["2025", "2026", "2027"]);
    expect(sorts(["2026", "2027"]).map(([, l]) => l).slice(0, 3)).toEqual(["Best average", "Profit 2027", "Profit 2026"]);
  });

  it("tier colours", () => {
    expect([tierTone("live"), tierTone("near"), tierTone("fail")]).toEqual(["up", "am", "z"]);
  });
});

it("says the test size of a year: 2 lots from 2027", () => {
  expect(["2021", "2026", "2027", "2028"].map(yearSize)).toEqual([
    "₹5 lakh capital, 1% risk per trade",
    "₹5 lakh capital, 1% risk per trade",
    "2 lots per trade",
    "2 lots per trade",
  ]);
});
