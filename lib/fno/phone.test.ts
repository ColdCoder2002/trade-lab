import { describe, expect, it } from "vitest";

import type { ChainRow } from "@/lib/fno/live";
import {
  dayRange,
  depthToken,
  moneyness,
  nearStrikes,
  parsePhoneColumns,
  quickLots,
  readView,
  stepPrice,
  togglePhoneColumn,
  viewQuery,
  type PhoneView,
} from "@/lib/fno/phone";

const q = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

describe("readView / viewQuery", () => {
  it("reads every screen and writes it back", () => {
    const views: PhoneView[] = [
      { name: "home", tab: "explore" },
      { name: "home", tab: "orders" },
      { name: "nifty" },
      { name: "chain" },
      { name: "chart", token: null },
      { name: "chart", token: "1010" },
      { name: "order", token: "1010", action: "sell" },
    ];
    for (const v of views) {
      const s = new URLSearchParams(viewQuery(v));
      expect(readView(s)).toEqual(v);
    }
  });
  it("falls back to the home screen", () => {
    expect(readView(q({ v: "nope" }))).toEqual({ name: "home", tab: "explore" });
    expect(readView(q({ v: "order" }))).toEqual({ name: "home", tab: "explore" });
    expect(readView(q({ tab: "x" }))).toEqual({ name: "home", tab: "explore" });
  });
  it("buys unless the URL says sell", () => {
    expect(readView(q({ v: "order", t: "5", a: "x" }))).toEqual({ name: "order", token: "5", action: "buy" });
  });
  it("asks depth only for an option screen", () => {
    expect(depthToken({ name: "chain" })).toBeUndefined();
    expect(depthToken({ name: "chart", token: null })).toBeUndefined();
    expect(depthToken({ name: "chart", token: "7" })).toBe("7");
    expect(depthToken({ name: "order", token: "8", action: "buy" })).toBe("8");
  });
});

describe("phone columns", () => {
  it("shows all by default and keeps the price column", () => {
    expect(parsePhoneColumns(null)).toHaveLength(9);
    expect(parsePhoneColumns('["iv"]')).toEqual(["ltp", "iv"]);
    expect(parsePhoneColumns("bad")).toHaveLength(9);
    expect(togglePhoneColumn(["ltp", "oi"], "ltp")).toEqual(["ltp", "oi"]);
    expect(togglePhoneColumn(["ltp", "oi"], "oi")).toEqual(["ltp"]);
    expect(togglePhoneColumn(["ltp", "iv"], "oi")).toEqual(["ltp", "oi", "iv"]);
  });
});

describe("strikes", () => {
  const rows = [25500, 25550, 25600, 25650, 25700, 25750, 25800].map((k) => ({ strike: String(k), ce: null, pe: null }) as ChainRow);
  it("tags ATM / ITM / OTM", () => {
    expect(moneyness("ce", "25650", "25650", 25660)).toBe("ATM");
    expect(moneyness("ce", "25600", "25650", 25660)).toBe("ITM");
    expect(moneyness("pe", "25600", "25650", 25660)).toBe("OTM");
    expect(moneyness("pe", "25700", "25650", 25660)).toBe("ITM");
  });
  it("picks strikes around the ATM one", () => {
    expect(nearStrikes(rows, "25650").map((r) => r.strike)).toEqual(["25550", "25600", "25650", "25700", "25750"]);
    expect(nearStrikes(rows, "25500", 1).map((r) => r.strike)).toEqual(["25500", "25550"]);
    expect(nearStrikes([], "1")).toEqual([]);
  });
  it("finds the day's range", () => {
    expect(dayRange([])).toBeNull();
    expect(dayRange([{ t: 1, o: 5, h: 9, l: 4, c: 6, v: 0 }, { t: 2, o: 6, h: 7, l: 2, c: 3, v: 0 }])).toEqual({ low: 2, high: 9 });
  });
});

describe("order page", () => {
  it("adds the chip's lots on a repeat tap", () => {
    expect(quickLots(1, null, 10)).toBe(10);
    expect(quickLots(10, 10, 10)).toBe(20);
    expect(quickLots(20, 10, 5)).toBe(5);
    expect(quickLots(95, 10, 10)).toBe(100); // capped at MAX_LOTS
  });
  it("steps the limit price by ticks", () => {
    expect(stepPrice(97.55, 1)).toBe(97.6);
    expect(stepPrice(97.55, -1)).toBe(97.5);
    expect(stepPrice(0.05, -1)).toBe(0.05);
  });
});
