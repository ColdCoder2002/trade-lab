import { describe, expect, it } from "vitest";

import { keyOf, packetExchange, packetToken, parseTick, request } from "./packet";
import { makePacket } from "./packet-fixture";

describe("Angel tick packets", () => {
  it("reads an LTP packet", () => {
    const p = makePacket({ mode: 1, exchange: 1, token: "26000", at: 1765262400000, ltp: 25893.25 });
    expect(packetToken(p)).toBe("26000");
    expect(packetExchange(p)).toBe(1);
    expect(parseTick(p)).toEqual({ mode: 1, exchange: 1, token: "26000", at: 1765262400000, ltp: 25893.25 });
  });

  it("reads a snap quote with OI and depth", () => {
    const p = makePacket({
      mode: 3,
      exchange: 2,
      token: "45678",
      ltp: 112.4,
      volume: 1234500,
      ohlc: [98, 130.5, 90.05, 101.2],
      oi: 5_600_000,
      levels: [
        { buy: true, qty: 650, price: 112.35, orders: 4 },
        { buy: false, qty: 325, price: 112.45, orders: 2 },
      ],
    });
    const t = parseTick(p)!;
    expect(t.token).toBe("45678");
    expect(t.ltp).toBe(112.4);
    expect(t.volume).toBe(1234500);
    expect([t.open, t.high, t.low, t.close]).toEqual([98, 130.5, 90.05, 101.2]);
    expect(t.oi).toBe(5_600_000);
    expect(t.buy).toEqual([{ qty: 650, price: 112.35, orders: 4 }]);
    expect(t.sell).toEqual([{ qty: 325, price: 112.45, orders: 2 }]);
  });

  it("ignores short packets", () => {
    expect(parseTick(new ArrayBuffer(10))).toBeNull();
  });

  it("builds subscribe requests per exchange", () => {
    expect(JSON.parse(request(1, 3, { 1: ["26000"], 2: ["1", "2"], 3: [] }))).toEqual({
      correlationID: "tl",
      action: 1,
      params: {
        mode: 3,
        tokenList: [
          { exchangeType: 1, tokens: ["26000"] },
          { exchangeType: 2, tokens: ["1", "2"] },
        ],
      },
    });
    expect(keyOf(2, "45678")).toBe("2:45678");
  });
});
