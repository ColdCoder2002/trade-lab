import { describe, expect, it } from "vitest";

import { aheadNow, barSpot, decided, progress, rowsFor, summary, type JSignal, type JTrade } from "@/lib/journal/patterns";

const t = (status: JTrade["status"], extra: Partial<JTrade> = {}): JTrade => ({
  code: "B1",
  status,
  skip: null,
  qty: 20,
  entry_day: "2026-12-01",
  entry: 1000,
  stop: 960,
  cur_stop: 960,
  target: 1080,
  exit_day: "2026-12-05",
  exit: 1080,
  last: 1080,
  gross: 8,
  cost: 0.4,
  net: 7.6,
  net_rs: 1520,
  today_rs: null,
  high: 1085,
  low: 990,
  days: 5,
  exit_by: "2026-12-19",
  ...extra,
});

const sig = (id: number, symbol: string, formed: string, b1: JTrade, others: Partial<JSignal["trades"]> = {}): JSignal => ({
  id,
  symbol,
  name: symbol,
  pattern: "hammer",
  pattern_name: "Hammer",
  formed,
  rank: 1,
  edge_avg: 3,
  edge_trades: 12,
  edge_win: 70,
  checks: null,
  buy_above: 1000,
  buy_until: formed,
  trades: { B1: b1, ...others },
});

const SIGNALS = [
  sig(1, "HAL", "2026-11-30", t("target")),
  sig(2, "ITC", "2026-11-30", t("stop", { exit: 960, net: -4.4, net_rs: -880, exit_day: "2026-12-02", days: 2 })),
  sig(3, "TCS", "2026-12-03", t("running", { exit_day: "2026-12-04", last: 1030, net: 2.6, net_rs: 520, today_rs: 200 })),
  sig(4, "SBIN", "2026-12-04", t("waiting", { qty: null, entry: null, net: null, net_rs: null })),
  sig(5, "LT", "2026-11-28", t("not_bought", { skip: "untriggered", qty: null, entry: null, net: null, net_rs: null, exit_day: null })),
];

describe("pattern journal maths", () => {
  it("splits one approach's trades into running, waiting and closed", () => {
    const r = rowsFor(SIGNALS, "B1");
    expect(r.running.map((x) => x.s.symbol)).toEqual(["TCS"]);
    expect(r.waiting.map((x) => x.s.symbol)).toEqual(["SBIN"]);
    expect(r.closed.map((x) => x.s.symbol)).toEqual(["HAL", "ITC", "LT"]); // newest exit first
    expect(rowsFor(SIGNALS, "A1").closed).toEqual([]);
  });

  it("adds up the summary after charges", () => {
    const s = summary(SIGNALS, "B1");
    expect([s.booked, s.running, s.total, s.today]).toEqual([640, 520, 1160, 200]);
    expect([s.closedN, s.won, s.winRate, s.runningN]).toEqual([2, 1, 50, 1]);
    expect([s.perTrade, s.avgWin, s.avgLoss, s.avgDays]).toEqual([1.6, 7.6, -4.4, 3.5]);
    expect(s.best).toEqual({ symbol: "HAL", net: 7.6 });
    expect(s.worst).toEqual({ symbol: "ITC", net: -4.4 });
    expect(s.charges).toBe(240); // 0.4% of ₹20,000 on 3 bought trades
    expect(s.curve).toEqual([
      { day: "2026-12-02", value: -880 },
      { day: "2026-12-05", value: 640 },
      { day: "now", value: 1160 },
    ]);
  });

  it("tracks the 6-month test and who is ahead", () => {
    expect(progress("2026-11-26", new Date("2026-12-02T12:00:00+05:30"))).toEqual({ day: 7, endsOn: "2027-05-24" });
    expect(progress(null, new Date())).toEqual({ day: 0, endsOn: null });
    const sums = { A1: summary(SIGNALS, "A1"), A2: summary(SIGNALS, "A2"), B1: summary(SIGNALS, "B1"), B2: summary(SIGNALS, "B2") };
    expect(aheadNow(sums)).toBe("B1");
    expect(decided(sums, 180)).toBe(false);
  });

  it("places the buy and the price on the SL → target bar", () => {
    expect(barSpot(t("running", { last: 1040 }))).toEqual({ entry: expect.closeTo(33.33, 1), now: expect.closeTo(66.67, 1) });
    expect(barSpot(t("running", { target: null, high: 1060, last: 1060 }))?.now).toBe(100); // trailing: up to the best high
    expect(barSpot(t("waiting", { stop: null }))).toBeNull();
  });
});
