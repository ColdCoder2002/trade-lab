import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makePacket } from "../../lib/relay/packet-fixture";
import { backoff, Hub, LINGER_MS, parseWant, PING_MS, type AngelEvents, type Sock } from "./hub";
import type { Creds } from "../live/ticket";

const creds = (j = "jwt1"): Creds => ({ u: 1, c: "A1", k: "key", j, f: "feed", e: 9e9 });

function fakeSock() {
  const sent: (string | ArrayBuffer)[] = [];
  const sock: Sock = { send: (d) => sent.push(d), close: () => {} };
  const json = () => sent.filter((d): d is string => typeof d === "string").map((d) => JSON.parse(d));
  const ticks = () => sent.filter((d) => typeof d !== "string");
  return { sock, sent, json, ticks };
}

function fakeAngel(fail = 0) {
  const sent: string[] = [];
  let events: AngelEvents | null = null;
  let closed = 0;
  const used: string[] = [];
  let failsLeft = fail;
  const dial = vi.fn(async (c: Creds, e: AngelEvents) => {
    used.push(c.j);
    if (failsLeft > 0) {
      failsLeft--;
      return null;
    }
    events = e;
    return { send: (d: string) => sent.push(d), close: () => closed++ };
  });
  return {
    dial,
    sent,
    used,
    subs: () => sent.filter((s) => s !== "ping").map((s) => JSON.parse(s)),
    tick: (b: ArrayBuffer) => events!.message(b),
    drop: () => events!.closed(),
    closed: () => closed,
  };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("parseWant", () => {
  it("accepts exchange -> numeric tokens", () => {
    expect(parseWant('{"want":{"1":["26000"],"2":["45678"]}}')).toEqual(new Set(["1:26000", "2:45678"]));
  });
  it("rejects junk, unknown exchanges and odd tokens", () => {
    expect(parseWant("nope")).toBeNull();
    expect(parseWant('{"want":{"9":["1"]}}')).toBeNull();
    expect(parseWant('{"want":{"1":["abc"]}}')).toBeNull();
    expect(parseWant('{"want":{"1":[1]}}')).toBeNull();
  });
  it("caps tokens per tab", () => {
    const many = Array.from({ length: 501 }, (_, i) => String(i));
    expect(parseWant(JSON.stringify({ want: { 2: many } }))).toBeNull();
  });
});

describe("Hub", () => {
  it("opens one Angel line, subscribes the union of tabs and routes ticks", async () => {
    const angel = fakeAngel();
    const hub = new Hub(angel.dial);
    const a = fakeSock();
    const b = fakeSock();
    hub.join(a.sock, creds());
    hub.join(b.sock, creds());
    await flush();
    expect(angel.dial).toHaveBeenCalledTimes(1);
    expect(a.json().at(-1)).toEqual({ type: "status", angel: "up" });

    hub.want(a.sock, '{"want":{"1":["26000"],"2":["111"]}}');
    hub.want(b.sock, '{"want":{"2":["111","222"]}}');
    expect(angel.subs()).toEqual([
      { correlationID: "tl", action: 1, params: { mode: 3, tokenList: [{ exchangeType: 1, tokens: ["26000"] }, { exchangeType: 2, tokens: ["111"] }] } },
      { correlationID: "tl", action: 1, params: { mode: 3, tokenList: [{ exchangeType: 2, tokens: ["222"] }] } },
    ]);

    angel.tick(makePacket({ mode: 3, exchange: 2, token: "222", ltp: 10 }));
    angel.tick(makePacket({ mode: 3, exchange: 1, token: "26000", ltp: 25900 }));
    expect(a.ticks()).toHaveLength(1);
    expect(b.ticks()).toHaveLength(1);

    // a tab leaving drops only what nobody else wants
    hub.leave(b.sock);
    expect(angel.subs().at(-1)).toEqual({
      correlationID: "tl",
      action: 0,
      params: { mode: 3, tokenList: [{ exchangeType: 2, tokens: ["222"] }] },
    });
  });

  it("pings Angel and closes the line a minute after the last tab leaves", async () => {
    const angel = fakeAngel();
    const hub = new Hub(angel.dial);
    const a = fakeSock();
    hub.join(a.sock, creds());
    await flush();
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(angel.sent).toContain("ping");

    hub.leave(a.sock);
    await vi.advanceTimersByTimeAsync(LINGER_MS - 1000);
    expect(angel.closed()).toBe(0);

    // back within the minute: same line
    const b = fakeSock();
    hub.join(b.sock, creds());
    hub.leave(b.sock);
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    expect(angel.closed()).toBe(1);
    expect(angel.dial).toHaveBeenCalledTimes(1);
    expect(hub.angel).toBe("down");
  });

  it("reconnects with backoff and resubscribes", async () => {
    const angel = fakeAngel(2);
    const hub = new Hub(angel.dial);
    const a = fakeSock();
    hub.join(a.sock, creds());
    hub.want(a.sock, '{"want":{"1":["26000"]}}');
    await flush();
    expect(hub.angel).toBe("down");
    await vi.advanceTimersByTimeAsync(backoff(1));
    await vi.advanceTimersByTimeAsync(backoff(2));
    expect(angel.dial).toHaveBeenCalledTimes(3);
    expect(hub.angel).toBe("up");
    expect(angel.subs()).toHaveLength(1);

    angel.drop();
    expect(a.json().at(-1)).toEqual({ type: "status", angel: "down" });
    await vi.advanceTimersByTimeAsync(backoff(1));
    expect(hub.angel).toBe("up");
    expect(angel.subs()).toHaveLength(2); // subscribed again on the new line
  });

  it("uses fresh tokens from a newer login", async () => {
    const angel = fakeAngel(1);
    const hub = new Hub(angel.dial);
    hub.join(fakeSock().sock, creds("old"));
    await flush();
    hub.join(fakeSock().sock, creds("new"));
    await vi.advanceTimersByTimeAsync(backoff(1));
    expect(angel.used).toEqual(["old", "new"]);
  });

  it("answers a bad wish list with an error", async () => {
    const hub = new Hub(fakeAngel().dial);
    const a = fakeSock();
    hub.join(a.sock, creds());
    hub.want(a.sock, "junk");
    expect(a.json().at(-1)).toEqual({ type: "error", code: "bad_request" });
  });
});
