import { describe, expect, it } from "vitest";

import type { PaperOrder } from "@/lib/paper/types";
import { changePct, groupOrders, levText, minus, orderLabel, share, sumPnl } from "@/lib/paper/view";

function o(id: number, patch: Partial<PaperOrder> = {}): PaperOrder {
  return {
    id,
    symbol: "ABC",
    side: "buy",
    product: "MIS",
    kind: "MARKET",
    role: "ENTRY",
    qty: 1,
    price: null,
    trigger: null,
    target: null,
    stop: null,
    status: "FILLED",
    reason: "",
    amo: false,
    parent_id: null,
    valid_day: null,
    fill_price: "100",
    fill_ts: 1,
    placed_at: "",
    source: "manual",
    ...patch,
  };
}

describe("paper view helpers", () => {
  it("groups bracket legs under the entry and keeps groups with a live leg open", () => {
    const rows = [o(3, { role: "STOP", parent_id: 1, status: "OPEN", kind: "SLM", side: "sell" }), o(2, { status: "CANCELLED" }), o(1, { target: "110", stop: "95" })];
    const g = groupOrders(rows);
    expect(g.open.map((x) => [x.order.id, x.legs.map((l) => l.id)])).toEqual([[1, [3]]]);
    expect(g.done.map((x) => x.order.id)).toEqual([2]);
  });

  it("labels orders", () => {
    expect(orderLabel(o(1, { kind: "LIMIT", price: "99.50", target: "110", stop: "95" }))).toBe("Limit @ 99.50 [T 110 / SL 95]");
    expect(orderLabel(o(2, { role: "STOP", kind: "SLM", trigger: "95" }))).toBe("Stop-loss · SL-M trg 95");
  });

  it("sums money exactly", () => {
    expect(sumPnl(["0.10", "0.20", "-1.05"])).toBe("-0.75");
  });
});

describe("leverage text", () => {
  it("drops trailing zeros", () => {
    expect(levText("4.00")).toBe("4x");
    expect(levText("2.86")).toBe("2.86x");
    expect(levText("3.50")).toBe("3.5x");
  });
});

describe("summary maths", () => {
  it("subtracts to the paisa", () => {
    expect(minus("174812.08", "13873.50")).toBe("160938.58");
    expect(minus("0.10", "0.30")).toBe("-0.20");
  });
  it("gives a share of the whole", () => {
    expect(share("160938.58", "174812.08")).toBe("92.1");
    expect(share("5", "0")).toBe("0.0");
  });
  it("gives a signed % change", () => {
    expect(changePct("180593.54", "174812.08")).toBe("+3.31");
    expect(changePct("24628.50", "24683.40")).toBe("-0.22");
    expect(changePct("1", "0")).toBe("+0.00");
  });
});
