import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Quote } from "@/lib/api";
import { CLOSE_AFTER_MS, PING_MS, RelayClient, retryDelay, type GetTicket } from "./client";
import { quiet, withTick } from "./overlay";
import { makePacket } from "./packet-fixture";

class FakeWs {
  static all: FakeWs[] = [];
  binaryType = "blob";
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(
    public url: string,
    public protocols: string[],
  ) {
    FakeWs.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  push(data: unknown) {
    this.onmessage?.({ data });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const ticket = vi.fn(async () => ({ url: "wss://relay.test/ws", ticket: "T" }));
const make = (t: GetTicket = ticket) => new RelayClient(t, FakeWs as unknown as new (u: string, p: string[]) => WebSocket);

beforeEach(() => {
  vi.useFakeTimers();
  FakeWs.all = [];
  ticket.mockClear();
});
afterEach(() => vi.useRealTimers());

const sub = (action: 0 | 1, mode: number, list: [number, string[]][]) => ({
  correlationID: "tl",
  action,
  params: { mode, tokenList: list.map(([exchangeType, tokens]) => ({ exchangeType, tokens })) },
});

describe("RelayClient", () => {
  it("connects with the ticket as a sub-protocol and subscribes on Angel", async () => {
    const c = make();
    c.subscribe(["1:26000", "2:111"], 2, () => {});
    await flush();
    const ws = FakeWs.all[0];
    expect(ws.url).toBe("wss://relay.test/ws");
    expect(ws.protocols).toEqual(["tl.v1", "T"]);
    expect(ws.binaryType).toBe("arraybuffer");
    expect(c.getStatus()).toBe("connecting");
    ws.open();
    expect(c.getStatus()).toBe("up");
    expect(JSON.parse(ws.sent[0])).toEqual(sub(1, 2, [[1, ["26000"]], [2, ["111"]]]));
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(ws.sent).toContain("ping");
  });

  it("asks each token once, in the fullest mode wanted, and steps down when that goes", async () => {
    const c = make();
    c.subscribe(["1:1"], 1, () => {});
    await flush();
    const ws = FakeWs.all[0];
    ws.open();
    const off = c.subscribe(["1:1"], 3, () => {});
    expect(ws.sent.slice(1).map((m) => JSON.parse(m))).toEqual([sub(0, 1, [[1, ["1"]]]), sub(1, 3, [[1, ["1"]]])]);
    off();
    expect(ws.sent.slice(3).map((m) => JSON.parse(m))).toEqual([sub(0, 3, [[1, ["1"]]]), sub(1, 1, [[1, ["1"]]])]);
  });

  it("hands ticks to the listeners of that key and keeps the newest", async () => {
    const c = make();
    const a = vi.fn();
    const b = vi.fn();
    c.subscribe(["1:26000"], 3, a);
    c.subscribe(["2:111"], 3, b);
    await flush();
    const ws = FakeWs.all[0];
    ws.open();
    ws.push("pong");
    ws.push(makePacket({ mode: 3, exchange: 1, token: "26000", ltp: 25900.5, oi: 0 }));
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    expect(c.tick("1:26000")?.ltp).toBe(25900.5);
    // a smaller packet keeps the fuller fields
    ws.push(makePacket({ mode: 1, exchange: 1, token: "26000", ltp: 25901 }));
    expect(c.tick("1:26000")).toMatchObject({ ltp: 25901, oi: 0 });
  });

  it("one line for many subscribers; closes a little after the last leaves", async () => {
    const c = make();
    const off1 = c.subscribe(["1:1"], 1, () => {});
    const off2 = c.subscribe(["1:2"], 1, () => {});
    await flush();
    expect(FakeWs.all).toHaveLength(1);
    const ws = FakeWs.all[0];
    ws.open();
    off1();
    expect(JSON.parse(ws.sent.at(-1)!)).toEqual(sub(0, 1, [[1, ["1"]]]));
    off2();
    await vi.advanceTimersByTimeAsync(CLOSE_AFTER_MS);
    expect(ws.closed).toBe(true);
    expect(c.getStatus()).toBe("off");
  });

  it("reconnects with a fresh ticket after a drop and subscribes again", async () => {
    const c = make();
    c.subscribe(["1:1"], 2, () => {});
    await flush();
    FakeWs.all[0].open();
    FakeWs.all[0].drop();
    expect(c.getStatus()).toBe("down");
    await vi.advanceTimersByTimeAsync(1000);
    expect(ticket).toHaveBeenCalledTimes(2);
    FakeWs.all[1].open();
    expect(JSON.parse(FakeWs.all[1].sent[0])).toEqual(sub(1, 2, [[1, ["1"]]]));
  });

  it("backs off, then retries only every 5 minutes when Angel keeps refusing", () => {
    expect([1, 2, 3, 4].map(retryDelay)).toEqual([1000, 2000, 4000, 8000]);
    expect(retryDelay(5)).toBe(300_000);
  });

  it("stays off (pages keep polling) when no ticket is given, and looks again later", async () => {
    const none = vi.fn(async () => null);
    const c = make(none);
    c.subscribe(["1:1"], 1, () => {});
    await flush();
    expect(c.getStatus()).toBe("off");
    expect(FakeWs.all).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(none).toHaveBeenCalledTimes(2);
  });
});

describe("tick overlay", () => {
  const q: Quote = {
    symbol: "RELIANCE",
    name: "Reliance",
    kind: "EQ",
    industry: "",
    token: "2885",
    ltp: "1500.00",
    open: "1490.00",
    high: "1510.00",
    low: "1480.00",
    prev_close: "1480.00",
    change: "20.00",
    change_pct: "1.35",
  };

  it("lays the tick's price over the quote, change against the previous close", () => {
    const t = { mode: 3, exchange: 1, token: "2885", at: 0, ltp: 1517.4, high: 1520, low: 0 };
    expect(withTick(q, t)).toMatchObject({ ltp: "1517.40", high: "1520.00", low: "1480.00", change: "37.40", change_pct: "2.53" });
    expect(withTick(q, undefined)).toBe(q);
  });

  it("knows when a stream has gone quiet", () => {
    expect(quiet(0, 1000, 20_000, 30_000)).toBe(false);
    expect(quiet(0, 1000, 32_000, 30_000)).toBe(true);
    expect(quiet(31_000, 1000, 32_000, 30_000)).toBe(false);
  });
});
