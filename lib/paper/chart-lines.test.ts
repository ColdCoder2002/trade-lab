import { describe, expect, it } from "vitest";

import { chartLines, dragChanges, openBook, pnlAt, quickOrders, snapTick } from "@/lib/paper/chart-lines";
import type { Holding, PaperOrder, Position, Snapshot } from "@/lib/paper/types";

function o(id: number, patch: Partial<PaperOrder> = {}): PaperOrder {
  return {
    id,
    symbol: "ABC",
    side: "buy",
    product: "MIS",
    kind: "LIMIT",
    role: "ENTRY",
    qty: 65,
    price: "251.00",
    trigger: null,
    target: null,
    stop: null,
    status: "OPEN",
    reason: "",
    amo: false,
    parent_id: null,
    valid_day: "2026-11-27",
    fill_price: null,
    fill_ts: null,
    placed_at: "",
    source: "chart",
    ...patch,
  };
}

function pos(patch: Partial<Position> = {}): Position {
  return { symbol: "ABC", token: "1", product: "MIS", qty: 65, avg: "252.20", ltp: "251.00", realized: "0", unrealized: "-78.00", pnl: "-78.00", pnl_pct: null, ...patch };
}

function hold(patch: Partial<Holding> = {}): Holding {
  return { symbol: "ABC", token: "1", qty: 10, avg: "200.00", ltp: "251.00", prev_close: "250", invested: "2000", value: "2510", pnl: "510.00", pnl_pct: "25.5", day_change: "10", ...patch };
}

function snap(patch: Partial<Snapshot> = {}): Snapshot {
  return {
    funds: {} as Snapshot["funds"],
    positions: [],
    holdings: [],
    orders: [],
    trades: [],
    new_fills: [],
    market_open: true,
    time: 0,
    ...patch,
  };
}

describe("chart lines", () => {
  it("draws a pending bracket entry with Rs P&L at its target and stop", () => {
    const lines = chartLines(snap({ orders: [o(1, { target: "276.00", stop: "212.65" })] }), "abc");
    expect(lines.map((l) => [l.kind, l.price, l.tag])).toEqual([
      ["entry", 251, "Buy LMT"],
      ["target", 276, "TP"],
      ["stop", 212.65, "SL"],
    ]);
    expect(pnlAt(lines[1], lines[1].price)).toBe(1625);
    expect(pnlAt(lines[2], lines[2].price)).toBe(-2492.75);
    expect(pnlAt(lines[0], 251)).toBeNull();
    expect(lines[1].action).toEqual({ type: "clear", orderId: 1, field: "target" });
    expect(lines[0].action).toEqual({ type: "cancel", orderId: 1 });
  });

  it("measures live legs from the position average, also for a short", () => {
    const long = chartLines(
      snap({
        positions: [pos()],
        orders: [o(2, { role: "TARGET", side: "sell", price: "276.00", parent_id: 1 }), o(3, { role: "STOP", side: "sell", kind: "SLM", price: null, trigger: "212.65", parent_id: 1 })],
      }),
      "ABC",
    );
    expect(long.map((l) => [l.kind, l.price])).toEqual([
      ["position", 252.2],
      ["target", 276],
      ["stop", 212.65],
    ]);
    expect(long[0].pnl).toBe("-78.00");
    expect(long[0].action).toEqual({ type: "exit", product: "MIS" });
    expect(pnlAt(long[1], 276)).toBe(1547);
    expect(long[2].drag?.field).toBe("trigger");

    const short = chartLines(snap({ positions: [pos({ qty: -10, avg: "100.00" })], orders: [o(4, { role: "STOP", side: "buy", kind: "SLM", qty: 10, price: null, trigger: "105.00" })] }), "ABC");
    expect(pnlAt(short[1], 105)).toBe(-50);
  });

  it("draws only today's position: older holdings stay off the chart, but still price the legs", () => {
    const lines = chartLines(
      snap({
        positions: [pos({ product: "CNC", qty: 3, avg: "4822.50", unrealized: "261.30" })],
        holdings: [hold({ qty: 5, avg: "4500.00" })],
        orders: [o(9, { role: "STOP", side: "sell", product: "CNC", kind: "SLM", qty: 8, price: null, trigger: "4400.00" })],
      }),
      "ABC",
    );
    expect(lines.map((l) => [l.kind, l.qty, l.price])).toEqual([
      ["position", 3, 4822.5],
      ["stop", 8, 4400],
    ]);
    expect(lines[0].action).toEqual({ type: "sell", product: "CNC", qty: 3 });
    // Leg P&L from the average of all 8 shares: (4822.50*3 + 4500*5) / 8 = 4620.9375.
    expect(pnlAt(lines[1], 4400)).toBe(-1767.5);
    expect(chartLines(snap({ holdings: [hold()] }), "ABC")).toEqual([]);
  });

  it("merges today's delivery lots with older holdings into one line", () => {
    const b = openBook(snap({ positions: [pos({ product: "CNC", qty: 10, avg: "300.00", unrealized: "-490.00" })], holdings: [hold()] }), "ABC");
    expect(b.get("CNC")).toEqual({ qty: 20, avg: 250, pnl: "20.00" });
  });

  it("skips other symbols, finished orders, market orders and the auto square-off", () => {
    const lines = chartLines(
      snap({
        positions: [pos({ symbol: "XYZ" }), pos({ qty: 0, avg: null })],
        orders: [o(1, { symbol: "XYZ" }), o(2, { status: "FILLED" }), o(3, { kind: "MARKET", price: null }), o(4, { role: "SQUAREOFF", kind: "MARKET", price: null })],
      }),
      "ABC",
    );
    expect(lines).toEqual([]);
    expect(chartLines(undefined, "ABC")).toEqual([]);
  });

  it("turns a drag into the right change", () => {
    expect(dragChanges(o(1), "price", 250.5)).toEqual({ price: "250.50" });
    expect(dragChanges(o(1), "target", 280)).toEqual({ target: "280.00" });
    expect(dragChanges(o(1, { kind: "SLM", trigger: "260", price: null }), "trigger", 262)).toEqual({ trigger: "262.00" });
    // SL keeps the trigger-to-limit gap.
    expect(dragChanges(o(1, { kind: "SL", trigger: "260.00", price: "261.00" }), "trigger", 262)).toEqual({ trigger: "262.00", price: "263.00" });
  });

  it("snaps to the 5 paise tick and offers the right quick orders", () => {
    expect(snapTick(251.12)).toBe(251.1);
    expect(snapTick(251.13)).toBe(251.15);
    expect(quickOrders(240, 251).map((q) => q.label)).toEqual(["Buy limit", "Sell stop"]);
    expect(quickOrders(260, 251).map((q) => q.label)).toEqual(["Sell limit", "Buy stop"]);
    expect(quickOrders(260, null).map((q) => q.kind)).toEqual(["LIMIT", "LIMIT"]);
  });
});
