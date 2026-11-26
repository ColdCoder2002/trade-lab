import { describe, expect, it } from "vitest";

import { formError, legPrices, newTicket, qtyFor, riskReward, toRequest } from "@/lib/paper/ticket";

describe("order ticket", () => {
  it("turns % target / stop into prices on the right side", () => {
    const buy = { ...newTicket("ABC", "buy"), qty: "10", useTarget: true, useStop: true, target: "10", stop: "5" };
    expect(legPrices(buy, 200)).toEqual({ target: 220.00000000000003, stop: 190 });
    const sell = { ...buy, side: "sell" as const };
    const p = legPrices(sell, 200);
    expect(p.target).toBeCloseTo(180);
    expect(p.stop).toBeCloseTo(210);
  });

  it("builds a request with only the fields the order type uses", () => {
    const f = { ...newTicket("ABC", "buy", "MIS"), kind: "LIMIT" as const, qty: "5", price: "99.999", trigger: "98" };
    expect(toRequest(f, 100)).toEqual({ symbol: "ABC", side: "buy", product: "MIS", kind: "LIMIT", qty: 5, price: "100.00", source: "manual" });
    const sl = { ...f, kind: "SLM" as const, trigger: "101", useStop: true, legMode: "price" as const, stop: "95" };
    expect(toRequest(sl, 100)).toMatchObject({ trigger: "101.00", stop: "95.00" });
  });

  it("explains the first problem", () => {
    const f = newTicket("ABC", "buy");
    expect(formError({ ...f, qty: "0" }, 100)).toMatch(/quantity/);
    expect(formError({ ...f, kind: "LIMIT" }, 100)).toMatch(/limit price/);
    expect(formError({ ...f, useTarget: true, legMode: "price", target: "90" }, 100)).toMatch(/above/);
    expect(formError(f, 100)).toBeNull();
  });

  it("risk / reward and quantity for an amount", () => {
    const f = { ...newTicket("ABC", "buy"), qty: "10", useTarget: true, useStop: true, legMode: "price" as const, target: "120", stop: "95" };
    expect(riskReward(f, 100)).toEqual({ risk: 50, reward: 200, ratio: 4 });
    expect(qtyFor(10000, 333, "CNC", 5)).toBe(30);
    expect(qtyFor(10000, 333, "MIS", 5)).toBe(150);
    expect(qtyFor(10000, 333, "MTF", 4)).toBe(120);
  });
});
