import { describe, expect, it } from "vitest";

import { positionLevels } from "@/lib/fno/marks";
import { closedByText, dayPnl, levelDistance, openTotal, dayTitle, doneOrders, exitProgress, exitsProblem, needsWatch, orderRequest, outsideTokens, pnlTitle, touched, type FnoOrder, type FnoPaper, type FnoPosition, type FnoTrip } from "@/lib/fno/paper";

const pos = (over: Partial<FnoPosition> = {}): FnoPosition => ({
  token: "1010",
  symbol: "X",
  opt: "CE",
  strike: "25900.00",
  expiry: "2026-12-15",
  lot_size: 65,
  product: "MIS",
  qty: 65,
  avg: "100.00",
  ltp: "104.00",
  realized_today: "0",
  charges_today: "20",
  stop: "90.00",
  target: "130.00",
  trail: null,
  opened_ts: 1,
  ...over,
});

const ord = (over: Partial<FnoOrder> = {}): FnoOrder => ({
  id: 1,
  token: "1010",
  symbol: "X",
  opt: "CE",
  strike: "25900",
  expiry: "2026-12-15",
  side: "buy",
  product: "MIS",
  kind: "LIMIT",
  role: "ENTRY",
  qty: 65,
  lot_size: 65,
  price: "95.00",
  trigger: null,
  target: null,
  stop: null,
  trail: null,
  status: "OPEN",
  reason: "",
  fill_price: null,
  fill_ts: null,
  placed_ts: 1,
  parent_id: null,
  ...over,
});

const paper = (positions: FnoPosition[], orders: FnoOrder[] = []): FnoPaper => ({
  day: "2026-01-05",
  is_today: true,
  wallet: { opening: "500000", cash: "0", premium_held: "0", margin_held: "0", blocked: "0", realized: "0", charges: "0", resets: 0 },
  today: { realized: "650", charges: "40", trades: 1, wins: 1, stops: 0 },
  positions,
  orders,
  marks: [],
  market_open: true,
  server_ts: 1,
});

describe("dayPnl", () => {
  it("adds booked P&L after charges and open positions at the live price", () => {
    const got = dayPnl(paper([pos()]), new Map([["1010", 110]]));
    expect(got).toEqual({ total: 610 + 650, realised: 610, open: 650, trades: 1, wins: 1, title: "Today" });
  });

  it("falls back to the server price when the chain does not have the option", () => {
    expect(dayPnl(paper([pos()]), new Map()).open).toBe(260); // (104 - 100) x 65
  });

  it("counts a short position the other way", () => {
    expect(dayPnl(paper([pos({ qty: -65 })]), new Map([["1010", 90]])).open).toBe(650);
  });
});

describe("touched", () => {
  const live = (p: number) => new Map([["1010", p]]);
  it("a buy limit is reached at or below its price", () => {
    expect(touched([ord()], live(95.05))).toBe(false);
    expect(touched([ord()], live(95))).toBe(true);
  });
  it("a sell stop is reached at or below its trigger", () => {
    const stop = ord({ side: "sell", kind: "SLM", role: "STOP", price: null, trigger: "90.00" });
    expect(touched([stop], live(90.5))).toBe(false);
    expect(touched([stop], live(89.9))).toBe(true);
  });
  it("ignores orders that are done", () => {
    expect(touched([ord({ status: "FILLED" })], live(1))).toBe(false);
  });
});

describe("orderRequest", () => {
  it("sends only the prices in use, as 2-decimal strings", () => {
    expect(orderRequest({ token: "1", action: "buy", product: "MIS", lots: 2, limit: null, stop: 80, target: null, trail: 2.5 })).toEqual({
      token: "1",
      side: "buy",
      product: "MIS",
      kind: "MARKET",
      lots: 2,
      stop: "80.00",
      trail: "2.50",
    });
  });
  it("drops a trailing step without a stop", () => {
    const r = orderRequest({ token: "1", action: "sell", product: "NRML", lots: 1, limit: 95.5, stop: null, target: 60, trail: 3 });
    expect(r).toEqual({ token: "1", side: "sell", product: "NRML", kind: "LIMIT", lots: 1, price: "95.50", target: "60.00" });
  });
});

describe("cards and lines", () => {
  it("places the price between stop and target", () => {
    expect(exitProgress(pos(), 110)).toBe(0.5);
    expect(exitProgress(pos(), 200)).toBe(1);
    expect(exitProgress(pos({ target: null }), 110)).toBeNull();
  });

  it("draws entry, stop and target of an open position", () => {
    expect(positionLevels(paper([pos({ trail: "5" })]), "1010").map((l) => [l.kind, l.price, l.title])).toEqual([
      ["entry", 100, "Long 1 lot"],
      ["stop", 90, "Trailing SL"],
      ["target", 130, "Target"],
    ]);
  });

  it("leaves unused exits out of the order list and watches while anything is open", () => {
    const p = paper([], [ord({ status: "CANCELLED", role: "STOP" }), ord({ id: 2, status: "FILLED", fill_ts: 5 })]);
    expect(doneOrders(p).map((o) => o.id)).toEqual([2]);
    expect(needsWatch(p)).toBe(false);
    expect(needsWatch(paper([pos()]))).toBe(true);
  });
});

describe("trade details and exits", () => {
  const trip = (closed_by: FnoTrip["closed_by"], trailed = false) => ({ closed_by, trailed }) as FnoTrip;
  it("says how a trade ended", () => {
    expect(closedByText(trip("TARGET"))).toBe("Target hit");
    expect(closedByText(trip("STOP"))).toBe("Stop loss hit");
    expect(closedByText(trip("STOP", true))).toBe("Trailing SL hit");
    expect(closedByText(trip("SQUAREOFF"))).toBe("Squared off at 15:15");
    expect(closedByText(trip(null))).toBe("Still open");
  });
  it("checks a position's exits against the live price", () => {
    expect(exitsProblem(true, 100, 80, 130, null)).toBeNull();
    expect(exitsProblem(true, 100, 105, null, null)).toContain("Stop loss must be below");
    expect(exitsProblem(false, 100, 90, null, null)).toContain("Stop loss must be above");
    expect(exitsProblem(false, 100, 120, 110, null)).toContain("Target must be below");
    expect(exitsProblem(true, 100, null, null, 5)).toBe("A trailing stop needs a stop loss.");
    expect(exitsProblem(true, null, 105, null, null)).toBeNull(); // no live price: the server checks
  });
});

describe("dayTitle", () => {
  it("says Today during the session and names the last session otherwise", () => {
    expect(dayTitle({ day: "2026-12-11", is_today: true })).toBe("Today");
    expect(dayTitle({ day: "2026-12-11", is_today: false })).toBe("Fri 11 Dec");
    expect(dayTitle(undefined)).toBe("Today");
    expect(pnlTitle("Today")).toBe("Today's P&L");
    expect(pnlTitle("Fri 11 Dec")).toBe("P&L · Fri 11 Dec");
  });
});

describe("levelDistance and openTotal", () => {
  it("shows a stop / target as points and rupees from the entry", () => {
    expect(levelDistance(pos(), "90.00")).toBe("−10.00 pts · −₹650");
    expect(levelDistance(pos(), "130.00")).toBe("+30.00 pts · +₹1,950");
    // a short position gains when the price falls
    expect(levelDistance(pos({ qty: -130 }), "110.00")).toBe("−10.00 pts · −₹1,300");
    expect(levelDistance(pos(), null)).toBeNull();
    expect(levelDistance(pos({ qty: 0 }), "90.00")).toBeNull();
  });
  it("adds the open P&L of open positions at live prices", () => {
    const paper = { positions: [pos(), pos({ token: "2", qty: 0 })] } as unknown as FnoPaper;
    expect(openTotal(paper, new Map([["1010", 110]]))).toBe(650);
    expect(openTotal(undefined, new Map())).toBe(0);
  });
});

describe("outsideTokens", () => {
  it("lists open positions and live orders the chain does not price", () => {
    const chain = new Map([["1010", 104]]);
    const p = paper(
      [pos(), pos({ token: "2020", expiry: "2026-12-29" }), pos({ token: "3030", qty: 0 })],
      [ord({ token: "4040" }), ord({ token: "5050", status: "FILLED" }), ord({ token: "2020" })],
    );
    expect(outsideTokens(p, chain)).toEqual(["2020", "4040"]);
    expect(outsideTokens(undefined, chain)).toEqual([]);
  });
});