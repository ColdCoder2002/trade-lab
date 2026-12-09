import { describe, expect, it } from "vitest";

import { activeFilters, NO_FILTER } from "@/lib/patterns/confirm";
import { groupLive, inPeriod, readPeriod, readUniverse, rowStatus, splitBest, stocksPerPattern } from "@/lib/patterns/group";
import type { LiveRow } from "@/lib/patterns/types";

const row = (symbol: string, pattern: string, side: LiveRow["side"], state: LiveRow["state"], day: string, extra: Partial<LiveRow> = {}): LiveRow => ({
  symbol,
  name: `${symbol} Ltd.`,
  industry: "",
  pattern,
  pattern_name: pattern,
  side,
  state,
  day,
  formed: day,
  cap: "large",
  watch: false,
  ...extra,
});

describe("top patterns first", () => {
  it("puts a stock whose own top pattern formed above a broke-out one, best profit first", () => {
    const edge = (avg: number) => ({ pattern: "x", name: "x", rank: 1, qualified: true, trades: 10, wins: 7, win_rate: 70, avg, avg_win: 5, avg_loss: -3, profit_factor: 3, recent_trades: 3, recent_avg: 1, beats: 2, fails: [] });
    const rows = [
      row("BROKE", "hammer", "bull", "triggered", "2026-11-27"),
      row("TOPLOW", "hammer", "bull", "confirmed", "2026-11-26", { edge: edge(1.2) }),
      row("TOPHIGH", "doji_star", "bull", "confirmed", "2026-11-26"),
      row("TOPHIGH", "hammer", "bull", "confirmed", "2026-11-26", { edge: edge(4.5) }),
    ];
    const g = groupLive(rows, "all", "all", "n500", null, NO_FILTER);
    expect(g.map((x) => x.symbol)).toEqual(["TOPHIGH", "TOPLOW", "BROKE"]);
    expect(g[0].rows.map((r) => r.pattern)).toEqual(["hammer", "doji_star"]); // its top pattern first
    // the ★ filter keeps only top patterns, and counts as an active filter
    const only = groupLive(rows, "all", "all", "n500", null, { ...NO_FILTER, top: true });
    expect(only.map((x) => [x.symbol, x.rows.map((r) => r.pattern)])).toEqual([
      ["TOPHIGH", ["hammer"]],
      ["TOPLOW", ["hammer"]],
    ]);
    expect(activeFilters({ ...NO_FILTER, top: true })).toBe(1);
  });
});

const ROWS: LiveRow[] = [
  row("AARTI", "inverted_hammer", "bull", "confirmed", "2026-11-27", { cap: "mid" }),
  row("AAVAS", "bullish_engulfing", "bull", "triggered", "2026-11-27", { formed: "2026-11-26", cap: "mid", watch: true }),
  row("AAVAS", "three_outside_up", "bull", "confirmed", "2026-11-27", { cap: "mid", watch: true }),
  row("AREM", "inverted_hammer", "bull", "confirmed", "2026-11-27"),
  row("AREM", "hanging_man", "bear", "confirmed", "2026-11-26"),
  row("HEG", "doji", "neutral", "confirmed", "2026-11-27", { cap: "small" }),
  row("PERSISTENT", "bullish_separating_lines", "bull", "confirmed", "2026-11-27"),
  row("ICICI", "dark_cloud_cover", "bear", "triggered", "2026-11-27", { formed: "2026-11-26" }),
];

describe("grouped candlestick patterns", () => {
  it("one entry per stock: broke out first, more same-direction patterns, mixed and neutral last", () => {
    const g = groupLive(ROWS, "all", "all", "n500");
    expect(g.map((x) => x.symbol)).toEqual(["AAVAS", "ICICI", "AARTI", "PERSISTENT", "AREM", "HEG"]);
    expect(g[0].rows.map((r) => r.pattern)).toEqual(["bullish_engulfing", "three_outside_up"]);
    expect(g.find((x) => x.symbol === "AREM")?.mixed).toBe(true);
    expect(g[0].lean).toEqual({ side: "bull", n: 2 });
    expect(g.find((x) => x.symbol === "AREM")?.lean).toEqual({ side: "mixed", n: 2 });
    expect(g.find((x) => x.symbol === "HEG")?.lean).toEqual({ side: "neutral", n: 1 });
  });

  it("filters by side, stock list and pattern, keeping the mixed badge", () => {
    const bear = groupLive(ROWS, "all", "bear", "n500");
    expect(bear.map((x) => x.symbol)).toEqual(["ICICI", "AREM"]);
    expect(bear[1].mixed).toBe(true);
    expect(groupLive(ROWS, "all", "all", "mid").map((x) => x.symbol)).toEqual(["AAVAS", "AARTI"]);
    expect(groupLive(ROWS, "all", "all", "wl").map((x) => x.symbol)).toEqual(["AAVAS"]);
    expect(groupLive(ROWS, "forming", "all", "n500")).toEqual([]);
    expect(groupLive(ROWS, "all", "all", "n500", "inverted_hammer").map((x) => x.symbol)).toEqual(["AARTI", "AREM"]);
    expect(stocksPerPattern(groupLive(ROWS, "all", "all", "n500")).get("inverted_hammer")).toBe(2);
  });

  it("more confirmations sort higher among equals, and the confirmation filters apply per pattern", () => {
    const checked = ROWS.map((r) => (r.symbol === "PERSISTENT" ? { ...r, checks: { n: 5, ok: [] } } : r.symbol === "AREM" && r.side === "bear" ? { ...r, checks: { n: 4, ok: [] } } : r));
    expect(groupLive(checked, "all", "all", "n500").map((x) => x.symbol)).toEqual(["AAVAS", "ICICI", "PERSISTENT", "AARTI", "AREM", "HEG"]);
    const four = groupLive(checked, "all", "all", "n500", null, { ...NO_FILTER, min: 4 });
    expect(four.map((x) => x.symbol)).toEqual(["PERSISTENT", "AREM"]);
    expect(four[1].rows.map((r) => r.pattern)).toEqual(["hanging_man"]);
    expect(four[1].mixed).toBe(true); // the badge still reads the stock's other patterns
  });

  it("short status with its dates, and what it means", () => {
    const broke = rowStatus(ROWS[1]);
    expect([broke.kind, broke.text]).toEqual(["broke", "↗ 26 → 27 Nov"]);
    expect(broke.tip).toContain("closed above the pattern's high");
    expect(rowStatus(ROWS[7]).tip).toContain("below the pattern's low");
    expect(rowStatus(row("X", "hammer", "bull", "triggered", "2026-12-01", { formed: "2026-11-28" })).text).toBe("↗ 28 Nov → 1 Dec");
    expect(rowStatus(ROWS[0])).toMatchObject({ kind: "confirmed", text: "✓ 27 Nov" });
    expect(rowStatus(row("X", "hammer", "bull", "forming", "2026-11-27"))).toMatchObject({ kind: "forming", text: "◔ 27 Nov · live" });
    expect(readUniverse("small")).toBe("small");
    expect(readUniverse("junk")).toBe("n500");
  });
});

describe("splitBest", () => {
  const checks = (n: number) => ({ n, ok: [] });
  const edge = (rank: number) => ({ pattern: "x", name: "x", rank, qualified: true, trades: 10, wins: 7, win_rate: 70, avg: 2, avg_win: 5, avg_loss: -3, profit_factor: 3, recent_trades: 3, recent_avg: 1, beats: 2, fails: [] });

  it("leads with the stock's own top pattern, best rank first", () => {
    const rows = [row("A", "doji", "neutral", "triggered", "2026-11-27", { checks: checks(6) }), row("A", "hammer", "bull", "confirmed", "2026-11-26", { checks: checks(2), edge: edge(2) }), row("A", "harami", "bull", "confirmed", "2026-11-26", { edge: edge(1) })];
    const { best, rest } = splitBest(rows);
    expect(best.pattern).toBe("harami");
    expect(rest.map((r) => r.pattern)).toEqual(["doji", "hammer"]);
  });

  it("then a broke-out pattern, then the most confirmations", () => {
    const a = row("A", "doji", "neutral", "confirmed", "2026-11-27", { checks: checks(6) });
    const b = row("A", "hammer", "bull", "triggered", "2026-11-26", { checks: checks(1) });
    expect(splitBest([a, b]).best.pattern).toBe("hammer");
    const c = row("A", "star", "bull", "confirmed", "2026-11-27", { checks: checks(3) });
    expect(splitBest([c, a]).best.pattern).toBe("doji");
  });

  it("puts unchecked patterns last in the rest", () => {
    const { rest } = splitBest([row("A", "a", "bull", "triggered", "2026-11-27"), row("A", "b", "bull", "forming", "2026-11-27"), row("A", "c", "bull", "confirmed", "2026-11-26", { checks: checks(4) })]);
    expect(rest.map((r) => r.pattern)).toEqual(["c", "b"]);
  });
});

describe("period filter", () => {
  const rows = [
    row("A", "hammer", "bull", "confirmed", "2026-12-10"),
    row("B", "hammer", "bull", "triggered", "2026-12-10", { formed: "2026-12-09" }),
    row("C", "doji", "neutral", "confirmed", "2026-12-08"),
    row("W", "hammer", "bull", "confirmed", "2026-11-30", { tf: "1w" }),
    row("X", "doji", "neutral", "triggered", "2026-11-30", { tf: "1w", formed: "2026-11-23" }),
  ];
  const names = (rs: LiveRow[]) => rs.map((r) => r.symbol);

  it("keeps daily patterns for All and Today, weekly-candle ones for Weekly", () => {
    expect(names(inPeriod(rows, "all", "2026-12-10"))).toEqual(["A", "B", "C"]);
    expect(names(inPeriod(rows, "today", "2026-12-10"))).toEqual(["A"]); // B formed the day before
    expect(names(inPeriod(rows, "today", undefined))).toEqual(["A", "B", "C"]);
    expect(names(inPeriod(rows, "weekly", "2026-12-10"))).toEqual(["W", "X"]);
    expect([readPeriod("weekly"), readPeriod("today"), readPeriod("week"), readPeriod(null)]).toEqual(["weekly", "today", "all", "all"]);
  });

  it("says which week a weekly pattern formed and broke out", () => {
    expect(rowStatus(rows[3])).toMatchObject({ kind: "confirmed", text: "✓ Wk 30 Nov" });
    expect(rowStatus(rows[4])).toMatchObject({ kind: "broke", text: "↗ Wk 23 Nov → 30 Nov" });
    expect(rowStatus(rows[4]).tip).toContain("weekly candle");
  });
});
