import { describe, expect, it } from "vitest";

import { ageLabel, band, DEFAULT_BOARD_FILTERS, filterBoard, industries, provenLabel, signalQty } from "@/lib/board/board";
import type { BoardHit, BoardRow } from "@/lib/board/types";

function row(symbol: string, over: Partial<BoardRow> = {}): BoardRow {
  return { symbol, name: `${symbol} Ltd`, industry: "IT", indices: ["NIFTY50"], score: 50, families: ["trend"], close: "100.00", change_pct: "1.00", hits: [], ...over };
}

describe("signal board", () => {
  const rows = [row("TCS", { score: 80 }), row("SBIN", { industry: "Banks", indices: ["NIFTY50", "BANKNIFTY"], families: ["momentum"] }), row("IRFC", { score: 20, indices: ["NIFTY500"] })];

  it("filters", () => {
    expect(filterBoard(rows, DEFAULT_BOARD_FILTERS)).toHaveLength(3);
    expect(filterBoard(rows, { ...DEFAULT_BOARD_FILTERS, minScore: 40 }).map((r) => r.symbol)).toEqual(["TCS", "SBIN"]);
    expect(filterBoard(rows, { ...DEFAULT_BOARD_FILTERS, index: "BANKNIFTY" }).map((r) => r.symbol)).toEqual(["SBIN"]);
    expect(filterBoard(rows, { ...DEFAULT_BOARD_FILTERS, industry: "Banks" })).toHaveLength(1);
    expect(filterBoard(rows, { ...DEFAULT_BOARD_FILTERS, family: "momentum" })).toHaveLength(1);
    expect(filterBoard(rows, { ...DEFAULT_BOARD_FILTERS, text: "irf" }).map((r) => r.symbol)).toEqual(["IRFC"]);
    expect(industries(rows)).toEqual(["Banks", "IT"]);
  });

  it("labels", () => {
    expect([band(85), band(55), band(10)]).toEqual(["strong", "medium", "weak"]);
    expect([ageLabel(0), ageLabel(1), ageLabel(3)]).toEqual(["today", "1 day ago", "3 days ago"]);
    const hit = (proven: BoardHit["proven"]): BoardHit => ({ strategy_id: "x", name: "X", family: "trend", age: 0, proven });
    expect(provenLabel(hit(null))).toBe("no record on this stock yet");
    expect(provenLabel(hit({ trades: 0, win_rate_pct: 0, profit_factor: null, return_pct: 0, buy_hold_pct: 10 }))).toBe("never traded on this stock");
    expect(provenLabel(hit({ trades: 12, win_rate_pct: 66.7, profit_factor: 1.84, return_pct: 45.2, buy_hold_pct: 30 }))).toBe("12 trades · 67% wins · PF 1.8 · +45% (buy & hold +30%)");
    expect(provenLabel(hit({ trades: 1, win_rate_pct: 100, profit_factor: null, return_pct: -3, buy_hold_pct: null }))).toBe("1 trade · 100% wins · no losses · -3%");
  });
});

describe("signal paper buy size", () => {
  it("risks 1% on the stop, capped at 10% of the account", () => {
    // Rs 10L, 5% stop: risk 10k -> 2L, capped at 1L; at Rs 500 that is 200 shares.
    expect(signalQty(1_000_000, 500, 5)).toBe(200);
    // 12% stop: risk 10k -> 83,333 -> 166 shares at 500.
    expect(signalQty(1_000_000, 500, 12)).toBe(166);
    expect(signalQty(1_000_000, 2_00_000, 5)).toBe(1);
    expect(signalQty(0, 500, 5)).toBe(0);
  });
});
