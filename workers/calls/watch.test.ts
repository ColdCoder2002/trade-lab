import { describe, expect, it, vi } from "vitest";

import { makePacket } from "../../lib/relay/packet-fixture";
import type { Creds } from "../live/ticket";
import { link, runApi } from "./index";
import {
  atFiveClose,
  crossed,
  inSession,
  nextAlarm,
  NIFTY,
  RETRY_MS,
  Watcher,
  type AngelEvents,
  type Pair,
  type RunIn,
  type RunOut,
  type Watch,
} from "./watch";

// Monday 5 Jan 2026 in IST
const ist = (h: number, m: number, s = 0) => Date.UTC(2026, 0, 5, h, m, s) - 330 * 60_000;
const creds: Creds = { u: 1, c: "A1", k: "key", j: "jwt", f: "feed", e: 9e9 };
const PAIR: Pair = { id: 7, tokens: ["501", "502"], entry: "180.00", peak: "180.00", stop_pct: "30", arm_pct: "50", give_pct: "30" };
const CALL: Watch = { id: 7, side: "CE", stop: 26000, target: 26060 };

function setup(answers: RunOut[]) {
  let now = ist(10, 0, 3);
  const bodies: RunIn[] = [];
  const sent: string[] = [];
  let events: AngelEvents | null = null;
  let closed = 0;
  const run = vi.fn(async (b: RunIn) => {
    bodies.push(b);
    return answers.shift() ?? { active: true, watch: [] };
  });
  const dial = vi.fn(async (_c: Creds, e: AngelEvents) => {
    events = e;
    return { send: (d: string) => sent.push(d), close: () => closed++ };
  });
  const w = new Watcher({ run, dial, open: async (t) => (t === "T" ? creds : null), now: () => now });
  return {
    w,
    run,
    dial,
    bodies,
    sent,
    tick: (ltp: number) => events?.message(makePacket({ mode: 1, exchange: 1, token: NIFTY, ltp }) as ArrayBuffer),
    option: (token: string, ltp: number) => events?.message(makePacket({ mode: 1, exchange: 2, token, ltp }) as ArrayBuffer),
    closed: () => closed,
    at: (ms: number) => (now = ms),
  };
}

describe("market clock", () => {
  it("knows the session and the 5-minute closes", () => {
    expect(inSession(ist(9, 15))).toBe(true);
    expect(inSession(ist(9, 14))).toBe(false);
    expect(inSession(ist(15, 36))).toBe(true);
    expect(inSession(ist(15, 37))).toBe(false);
    expect(inSession(Date.UTC(2026, 0, 4, 5, 0))).toBe(false); // Sunday
    expect(atFiveClose(ist(9, 20, 3))).toBe(true);
    expect(atFiveClose(ist(9, 15, 3))).toBe(false);
    expect(atFiveClose(ist(9, 21, 3))).toBe(false);
    expect(nextAlarm(ist(10, 0, 3))).toBe(ist(10, 1, 3));
  });

  it("finds crossed levels for calls and puts", () => {
    const put: Watch = { id: 8, side: "PE", stop: 26060, target: 26000 };
    expect(crossed([CALL, put], 26030)).toEqual([]);
    expect(crossed([CALL, put], 26000)).toEqual([CALL, put]);
    expect(crossed([CALL, put], 26061)).toEqual([CALL, put]);
  });
});

describe("Watcher", () => {
  it("asks the API after each 5-minute close, not in between", async () => {
    const f = setup([]);
    expect(await f.w.alarm()).toBe(ist(10, 1, 3));
    f.at(ist(10, 1, 3));
    await f.w.alarm();
    expect(f.run).toHaveBeenCalledTimes(1);
  });

  it("sleeps for the day when nothing is switched on, until woken", async () => {
    const f = setup([{ active: false, watch: [] }]);
    await f.w.alarm();
    f.at(ist(10, 5, 3));
    await f.w.alarm();
    expect(f.run).toHaveBeenCalledTimes(1);
    f.w.wake();
    await f.w.alarm();
    expect(f.run).toHaveBeenCalledTimes(2);
  });

  it("opens Angel's socket for an open call and posts the crossing tick once", async () => {
    const f = setup([{ active: true, watch: [CALL] }, { active: true, watch: [CALL], ticket: "T" }]);
    await f.w.alarm();
    expect(f.bodies).toEqual([{ backup: false, ticket: false }, { ticket: true }]);
    expect(f.w.socketUp).toBe(true);
    expect(JSON.parse(f.sent[0])).toMatchObject({ action: 1, params: { mode: 1 } });
    f.tick(26030);
    f.tick(26062);
    f.tick(26070);
    await Promise.resolve();
    expect(f.bodies.slice(2)).toEqual([{ tick: 26062 }]);
    // the API closed the call: the socket goes
    await vi.waitFor(() => expect(f.closed()).toBe(1));
    expect(f.w.socketUp).toBe(false);
  });

  it("watches signals too: a call and a signal with the same id are both posted", async () => {
    const signal: Watch = { kind: "watch", id: 7, side: "PE", stop: 26070, target: 25990 };
    const both = [{ ...CALL, kind: "call" as const }, signal];
    const f = setup([{ active: true, watch: both, ticket: "T" }, { active: true, watch: [signal] }]);
    await f.w.alarm();
    f.tick(26062); // the call's target
    await vi.waitFor(() => expect(f.w.watch).toEqual([signal]));
    f.tick(26071); // the signal's stop
    expect(f.bodies.slice(1)).toEqual([{ tick: 26062 }, { tick: 26071 }]);
  });

  it("posts a crossing again when the API failed", async () => {
    const f = setup([{ active: true, watch: [CALL], ticket: "T" }]);
    await f.w.alarm();
    f.run.mockRejectedValueOnce(new Error("down"));
    f.tick(26062);
    await vi.waitFor(() => expect(f.w.failures).toBe(1));
    await Promise.resolve();
    f.tick(26062); // too soon
    expect(f.run).toHaveBeenCalledTimes(2);
    f.at(ist(10, 0, 3) + RETRY_MS);
    f.tick(26062);
    expect(f.run).toHaveBeenCalledTimes(3);
  });

  it("streams both options of a straddle, keeps the best price and posts the fall to its floor", async () => {
    const f = setup([{ active: true, watch: [], pairs: [PAIR], ticket: "T" }, { active: true, watch: [], pairs: [] }]);
    await f.w.alarm();
    expect(JSON.parse(f.sent[1])).toMatchObject({ action: 1, params: { tokenList: [{ exchangeType: 2, tokens: ["501", "502"] }] } });
    f.tick(1); // Nifty's price says nothing about it
    f.option("501", 150); // the other one's price is not known yet
    f.option("502", 60);
    f.option("501", 260); // 320: the floor is now 278
    f.option("501", 220); // 280
    expect(f.bodies).toHaveLength(1);
    f.option("501", 217.5);
    f.option("501", 210); // posted once
    await vi.waitFor(() => expect(f.closed()).toBe(1));
    expect(f.bodies.slice(1)).toEqual([{ pairs: [{ id: 7, peak: 320, last: 277.5 }] }]);
  });

  it("sends a straddle's best price with every 5-minute post and keeps the higher one", async () => {
    const f = setup([{ active: true, watch: [], pairs: [PAIR], ticket: "T" }, { active: true, watch: [], pairs: [{ ...PAIR, peak: "190" }] }]);
    await f.w.alarm();
    f.option("501", 100);
    f.option("502", 110);
    f.option("502", 95);
    f.at(ist(10, 5, 3));
    await f.w.alarm();
    expect(f.bodies[1]).toEqual({ backup: false, ticket: false, pairs: [{ id: 7, peak: 210 }] });
    f.at(ist(10, 10, 3));
    await f.w.alarm();
    expect(f.bodies[2].pairs).toEqual([{ id: 7, peak: 210 }]);
    expect(f.sent).toHaveLength(2); // asked for its options once
  });

  it("checks a straddle every minute when the socket is down", async () => {
    const f = setup([{ active: true, watch: [], pairs: [PAIR], ticket: "bad" }]);
    await f.w.alarm();
    f.at(ist(10, 1, 3));
    await f.w.alarm();
    expect(f.bodies[1]).toEqual({ backup: false, ticket: true, pairs: [{ id: 7, peak: 180 }] });
  });

  it("without a socket checks every minute (1-minute candles on the API)", async () => {
    const f = setup([{ active: true, watch: [CALL], ticket: "bad" }]);
    await f.w.alarm();
    expect(f.w.socketUp).toBe(false);
    f.at(ist(10, 1, 3));
    await f.w.alarm();
    expect(f.bodies[1]).toEqual({ backup: false, ticket: true });
  });

  it("stops outside market hours", async () => {
    const f = setup([]);
    f.at(ist(15, 40));
    expect(await f.w.alarm()).toBeNull();
    expect(f.run).not.toHaveBeenCalled();
  });

  it("an API failure is counted and the alarm goes on", async () => {
    const f = setup([]);
    f.run.mockRejectedValueOnce(new Error("down"));
    expect(await f.w.alarm()).toBe(ist(10, 1, 3));
    expect(f.w.failures).toBe(1);
  });
});

describe("link", () => {
  it("asks for ArrayBuffer messages before accepting (Cloudflare's default is Blob)", () => {
    const seen: string[] = [];
    const ws = { binaryType: "blob", accept: () => seen.push(ws.binaryType), addEventListener: vi.fn(), send: vi.fn(), close: vi.fn() };
    link(ws as never, { message: vi.fn(), closed: vi.fn() });
    expect(seen).toEqual(["arraybuffer"]);
  });
});

describe("runApi", () => {
  it("posts with the secret in a header, never in the URL", async () => {
    const calls: [string, RequestInit][] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Response.json({ active: true, watch: [] });
    }) as unknown as typeof fetch;
    const env = { API_URL: "https://api.test", CRON_SECRET: "s".repeat(40), RELAY_KEY: "", WATCHER: null as never };
    await runApi(env, { backup: true }, fake);
    expect(calls[0][0]).toBe("https://api.test/api/cron/fno/calls/run");
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe(`Bearer ${"s".repeat(40)}`);
  });
});
