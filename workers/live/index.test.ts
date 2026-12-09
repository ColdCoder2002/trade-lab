import { describe, expect, it } from "vitest";

import { ANGEL_WS, handle, makeDial, originAllowed, type Env } from "./index";
import { importKey, openTicket, ticketFromProtocols } from "./ticket";

const KEY_B64 = Buffer.alloc(32, 7).toString("base64");

/** Same layout as backend/services/relay.py. */
async function seal(payload: object, keyB64 = KEY_B64): Promise<string> {
  const key = await crypto.subtle.importKey("raw", Buffer.from(keyB64, "base64"), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode("tl-relay-v1") }, key, new TextEncoder().encode(JSON.stringify(payload))),
  );
  return Buffer.concat([iv, ct]).toString("base64url");
}

const good = { u: 1, c: "A1", k: "key", j: "jwt", f: "feed", e: 2_000_000_000 };

describe("relay ticket", () => {
  it("opens a ticket sealed with the shared key", async () => {
    const key = await importKey(KEY_B64);
    expect(await openTicket(await seal(good), key, 1_900_000_000)).toEqual(good);
  });

  it("refuses expired, forged and incomplete tickets", async () => {
    const key = await importKey(KEY_B64);
    expect(await openTicket(await seal(good), key, 2_000_000_001)).toBeNull();
    expect(await openTicket(await seal(good, Buffer.alloc(32, 1).toString("base64")), key, 0)).toBeNull();
    expect(await openTicket(await seal({ ...good, j: "" }), key, 0)).toBeNull();
    expect(await openTicket("not-a-ticket", key, 0)).toBeNull();
  });

  it("reads the ticket from the sub-protocols only", () => {
    expect(ticketFromProtocols("tl.v1, abc")).toBe("abc");
    expect(ticketFromProtocols("other, abc")).toBeNull();
    expect(ticketFromProtocols(null)).toBeNull();
  });
});

describe("relay entry", () => {
  const env: Env = { RELAY_KEY: KEY_B64, ALLOWED_ORIGINS: "https://app.example, http://localhost:3000" };
  const ws = (headers: Record<string, string>) =>
    new Request("https://relay.example/ws", { headers: { Upgrade: "websocket", ...headers } });
  const fakeDial = () => {
    const seen: unknown[] = [];
    const dial = async (c: unknown) => {
      seen.push(c);
      return new Response("handed over");
    };
    return { dial, seen };
  };

  it("checks the origin list", () => {
    expect(originAllowed("http://localhost:3000", "https://a, http://localhost:3000")).toBe(true);
    expect(originAllowed("https://evil.example", "https://a")).toBe(false);
    expect(originAllowed(null, "https://a")).toBe(false);
  });

  it("opens Angel for a good ticket", async () => {
    const d = fakeDial();
    const ticket = await seal({ ...good, e: Date.now() / 1000 + 60 });
    const res = await handle(ws({ Origin: "https://app.example", "Sec-WebSocket-Protocol": `tl.v1, ${ticket}` }), env, d.dial);
    expect(await res.text()).toBe("handed over");
    expect(d.seen).toEqual([{ ...good, e: expect.any(Number) }]);
  });

  it("refuses other origins, missing tickets and plain requests", async () => {
    const d = fakeDial();
    const ticket = await seal({ ...good, e: Date.now() / 1000 + 60 });
    expect((await handle(ws({ Origin: "https://evil.example", "Sec-WebSocket-Protocol": `tl.v1, ${ticket}` }), env, d.dial)).status).toBe(403);
    expect((await handle(ws({ Origin: "https://app.example" }), env, d.dial)).status).toBe(401);
    expect((await handle(new Request("https://relay.example/ws"), env, d.dial)).status).toBe(426);
    expect((await handle(new Request("https://relay.example/health"), env, d.dial)).status).toBe(200);
    expect(d.seen).toHaveLength(0);
  });

  it("puts the user's own tokens in Angel's headers, never in the URL", async () => {
    const calls: [string, RequestInit][] = [];
    const dial = makeDial(async (url, init) => {
      calls.push([url, init]);
      return new Response("no socket"); // Angel refused
    });
    const res = await dial(good);
    expect(res.status).toBe(502);
    const [url, init] = calls[0];
    expect(url).toBe(ANGEL_WS);
    expect(url).not.toContain("jwt");
    expect(init.headers).toEqual({
      Upgrade: "websocket",
      Authorization: "Bearer jwt",
      "x-api-key": "key",
      "x-client-code": "A1",
      "x-feed-token": "feed",
    });
  });
});
