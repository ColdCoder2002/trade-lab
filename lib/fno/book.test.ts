import { describe, expect, it } from "vitest";

import {
  autoShown,
  capitalPct,
  capitalUsed,
  heatmap,
  inRange,
  rangeStart,
  level,
  limitUsed,
  lotsPnl,
  historyDays,
  tally,
  type FnoHistoryItem,
  monthLabels,
  todayItems,
  type FnoCall,
  type FnoCalls,
  type FnoDay,
  type FnoWatch,
} from "./book";

const day = (d: string, net: number, trades = 1): FnoDay => ({ day: d, net: String(net), trades, wins: net > 0 ? 1 : 0 });

describe("heatmap", () => {
  it("bigger profit = darker green, bigger loss = darker red", () => {
    expect(level(null, 1000)).toBe(0);
    expect(level(0, 1000)).toBe(0);
    expect(level(1000, 1000)).toBe(4);
    expect(level(100, 1000)).toBe(1);
    expect(level(600, 1000)).toBe(3);
    expect(level(-1000, 1000)).toBe(-4);
    expect(level(-260, 1000)).toBe(-2);
  });

  it("lays the days out Monday-Friday, one column per week", () => {
    // Tue 1 Dec 2026 ... Tue 15 Dec 2026
    const weeks = heatmap([day("2026-12-01", 500), day("2026-12-14", -2000)], "2026-12-01", "2026-12-15");
    expect(weeks).toHaveLength(3);
    expect(weeks[0].map((c) => c.day)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(weeks[0][1]).toMatchObject({ net: 500, level: 1 });
    expect(weeks[2][0]).toMatchObject({ day: "2026-12-14", net: -2000, level: -4 });
    expect(weeks[2][2]).toMatchObject({ day: "2026-12-16", future: true, net: null });
    expect(monthLabels(weeks)).toEqual(["Nov", "Dec", null]);
  });
});

describe("limits", () => {
  it("shows how much of a loss limit is used", () => {
    expect(limitUsed("-5000", "10000")).toBe(50);
    expect(limitUsed("3000", "10000")).toBe(0);
    expect(limitUsed("-15000", "10000")).toBe(100);
  });
});

describe("capital", () => {
  it("is price x quantity, both sides", () => {
    expect(capitalUsed("120.45", 195)).toBe(23487.75);
    expect(capitalUsed("100", -65)).toBe(6500);
    expect(capitalUsed(null, 65)).toBe(0);
  });
  it("shows the share of the trading capital", () => {
    expect(capitalPct(23487.75, "500000.00")).toBe(4.7);
    expect(capitalPct(10, 0)).toBe(0);
  });
});

describe("heatmap range", () => {
  it("starts 1 month to 1 year back", () => {
    expect(rangeStart("1m", "2026-12-15")).toBe("2026-11-15");
    expect(rangeStart("3m", "2026-12-15")).toBe("2026-09-15");
    expect(rangeStart("1y", "2026-12-15")).toBe("2025-12-16");
  });
  it("keeps only the days inside and counts them", () => {
    const r = inRange([day("2026-11-30", 50), day("2026-12-01", 100), day("2026-12-02", -20), day("2026-12-03", 0)], "2026-12-01", "2026-12-03");
    expect(r.days.map((d) => d.day)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect([r.green, r.red]).toEqual([1, 1]);
  });
});

describe("calls page today", () => {
  const call = (over: Partial<FnoCall> = {}): FnoCall =>
    ({ id: 1, day: "2026-12-15", strategy: "x", strategy_name: "X", reason: "r", at_ts: 100, valid_till: 700, status: "OPEN", ...over }) as FnoCall;
  const watch = (over: Partial<FnoWatch> = {}): FnoWatch =>
    ({ id: 9, at_ts: 200, side: "CE", skipped: false, call_id: null, strategies: [], valid_till: 800, ...over }) as FnoWatch;
  const page = (calls: FnoCall[], w: FnoWatch[]): FnoCalls =>
    ({ calls, watch: w, today: "2026-12-15", switches: [], auto: [] }) as unknown as FnoCalls;

  it("splits what can still be taken from the rest, newest first", () => {
    const why = [{ key: "x", name: "X", tier: "live", reason: "r" }, { key: "y", name: "Y", tier: "near", reason: "s" }];
    const d = page(
      [call(), call({ id: 2, day: "2026-12-14" })],
      [watch(), watch({ id: 10, at_ts: 100, call_id: 1, strategies: why }), watch({ id: 11, skipped: true }), watch({ id: 12, at_ts: 50, valid_till: 60 })],
    );
    const t = todayItems(d, 650);
    expect(t.live.map((i) => i.kind)).toEqual(["watch", "call"]);
    expect(t.earlier.map((i) => (i.kind === "watch" ? i.watch.id : i.call.id))).toEqual([12]);
    const c = t.live[1]!;
    expect(c.kind === "call" && c.why.map((w) => w.key)).toEqual(["x", "y"]);
    // after 10 minutes nothing can be taken; "calls only" hides the watch signals
    expect(todayItems(d, 900).live).toEqual([]);
    expect(todayItems(d, 650, true).live.map((i) => i.kind)).toEqual(["call"]);
  });

  it("a call without its watch row shows its own strategy", () => {
    const [i] = todayItems(page([call()], []), 0).live;
    expect(i?.kind === "call" && i.why).toEqual([{ key: "x", name: "X", tier: "live", reason: "r" }]);
  });

  it("auto switches shown before All 40 opens", () => {
    const d = { switches: [{ key: "a", name: "A", alerts: true }, { key: "b", name: "B", alerts: false }, { key: "c", name: "C", alerts: false }], auto: ["c"] } as unknown as FnoCalls;
    expect(autoShown(d).map((s) => s.key)).toEqual(["a", "c"]);
  });
});

describe("lotsPnl", () => {
  it("P&L of 2 lots of 65 before charges", () => {
    expect(lotsPnl("177.30", "201.95", 2, 65)).toBe(3204.5);
    expect(lotsPnl("160.75", "150.35", 2, 65)).toBe(-1352);
    expect(lotsPnl(100, 100, 2, 65)).toBe(0);
  });
});

describe("calls history", () => {
  const item = (over: Partial<FnoHistoryItem>): FnoHistoryItem =>
    ({ kind: "watch", id: 1, day: "2026-12-15", at_ts: 100, side: "CE", label: "x", name: "n", agree: 1, status: "TARGET", r: "2", small: "100", ...over }) as FnoHistoryItem;

  it("totals finished items and counts the running ones", () => {
    expect(tally(["2425.00", "-2555.00", null, "0"])).toEqual({ pnl: -130, won: 1, lost: 1, open: 1, count: 4 });
  });

  it("groups by day, newest first, with a tally per day; calls only drops watch", () => {
    const items = [
      item({ id: 1, day: "2026-12-14", at_ts: 50, small: "-500" }),
      item({ id: 2, day: "2026-12-15", at_ts: 10, small: "300", kind: "call" }),
      item({ id: 3, day: "2026-12-15", at_ts: 20, small: "200" }),
    ];
    const days = historyDays(items);
    expect(days.map((d) => d.day)).toEqual(["2026-12-15", "2026-12-14"]);
    expect(days[0].items.map((i) => i.id)).toEqual([3, 2]);
    expect(days[0].tally.pnl).toBe(500);
    expect(historyDays(items, true).map((d) => d.items.length)).toEqual([1]);
  });
});
