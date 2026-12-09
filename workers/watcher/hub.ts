// Phase 5.1 step 5 (not deployed yet): one Angel WebSocket held by a Durable Object, for
// alerts while the app is closed. Live pages use the pass-through line in workers/live instead.
// Pure logic (no Cloudflare APIs) so it can be tested with fakes.

import { keyOf, MODE, packetExchange, packetToken, request, type Want } from "../../lib/relay/packet";
import type { Creds } from "../live/ticket";

export type Sock = { send: (data: string | ArrayBuffer) => void; close: (code?: number, reason?: string) => void };
export type AngelLink = { send: (data: string) => void; close: () => void };
export type AngelEvents = { message: (data: string | ArrayBuffer) => void; closed: () => void };
/** Open Angel's socket with these credentials; null when Angel refused or could not be reached. */
export type Dial = (creds: Creds, events: AngelEvents) => Promise<AngelLink | null>;

export type AngelState = "connecting" | "up" | "down";

export const PING_MS = 10_000;
export const LINGER_MS = 60_000; // keep Angel open this long after the last tab leaves
export const MAX_TOKENS = 500; // per tab; Angel allows 1000 per connection
const EXCHANGES = new Set([1, 2, 3, 4]);
const TOKEN = /^[0-9]{1,12}$/;

/** A tab's wish list, checked; null when the message is not one. */
export function parseWant(raw: string): Set<string> | null {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  const want = (msg as { want?: unknown })?.want;
  if (!want || typeof want !== "object") return null;
  const keys = new Set<string>();
  for (const [ex, tokens] of Object.entries(want as Record<string, unknown>)) {
    const exchange = Number(ex);
    if (!EXCHANGES.has(exchange) || !Array.isArray(tokens)) return null;
    for (const t of tokens) {
      if (typeof t !== "string" || !TOKEN.test(t)) return null;
      keys.add(keyOf(exchange, t));
    }
  }
  return keys.size <= MAX_TOKENS ? keys : null;
}

function group(keys: Iterable<string>): Want {
  const out: Record<number, string[]> = {};
  for (const k of keys) {
    const [ex, token] = k.split(":");
    (out[Number(ex)] ??= []).push(token);
  }
  return out;
}

export function backoff(failures: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, failures - 1));
}

export class Hub {
  private clients = new Map<Sock, Set<string>>();
  private creds: Creds | null = null;
  private link: AngelLink | null = null;
  private state: AngelState = "down";
  private subscribed = new Set<string>();
  private failures = 0;
  private ping: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private linger: ReturnType<typeof setTimeout> | null = null;

  constructor(private dial: Dial) {}

  get tabs(): number {
    return this.clients.size;
  }

  get angel(): AngelState {
    return this.state;
  }

  join(sock: Sock, creds: Creds): void {
    // a newer login brings fresh tokens; use them from the next connect
    if (!this.creds || this.creds.j !== creds.j) {
      this.creds = creds;
      this.failures = 0;
    }
    this.clients.set(sock, new Set());
    if (this.linger) clearTimeout(this.linger);
    this.linger = null;
    sock.send(this.status());
    this.ensure();
  }

  want(sock: Sock, raw: string): void {
    if (!this.clients.has(sock)) return;
    const keys = parseWant(raw);
    if (!keys) {
      sock.send(JSON.stringify({ type: "error", code: "bad_request" }));
      return;
    }
    this.clients.set(sock, keys);
    this.sync();
  }

  leave(sock: Sock): void {
    if (!this.clients.delete(sock)) return;
    this.sync();
    if (this.clients.size === 0 && !this.linger) {
      this.linger = setTimeout(() => this.shutdown(), LINGER_MS);
    }
  }

  private status(): string {
    return JSON.stringify({ type: "status", angel: this.state });
  }

  private broadcast(msg: string): void {
    for (const s of this.clients.keys()) s.send(msg);
  }

  private setState(next: AngelState): void {
    if (next === this.state) return;
    this.state = next;
    this.broadcast(this.status());
  }

  private ensure(): void {
    if (this.link || this.state === "connecting" || this.retry || !this.creds || this.clients.size === 0) return;
    void this.connect(this.creds);
  }

  private async connect(creds: Creds): Promise<void> {
    this.setState("connecting");
    let link: AngelLink | null = null;
    try {
      link = await this.dial(creds, {
        message: (data) => this.fromAngel(data),
        closed: () => this.lost(link),
      });
    } catch {
      link = null;
    }
    if (!link) {
      this.lost(null);
      return;
    }
    if (this.clients.size === 0) {
      link.close();
      this.setState("down");
      return;
    }
    this.link = link;
    this.subscribed = new Set();
    this.failures = 0;
    this.ping = setInterval(() => this.link?.send("ping"), PING_MS);
    this.setState("up");
    this.sync();
  }

  private lost(link: AngelLink | null): void {
    if (link && link !== this.link) return; // an old socket closing late
    this.link = null;
    this.subscribed = new Set();
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    this.setState("down");
    if (this.clients.size === 0) return;
    this.failures += 1;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.ensure();
    }, backoff(this.failures));
  }

  private sync(): void {
    if (!this.link) return;
    const union = new Set<string>();
    for (const keys of this.clients.values()) keys.forEach((k) => union.add(k));
    const add = [...union].filter((k) => !this.subscribed.has(k));
    const drop = [...this.subscribed].filter((k) => !union.has(k));
    if (drop.length) this.link.send(request(0, MODE.snap, group(drop)));
    if (add.length) this.link.send(request(1, MODE.snap, group(add)));
    this.subscribed = union;
  }

  private fromAngel(data: string | ArrayBuffer): void {
    if (typeof data === "string") return; // "pong" or a notice
    const key = keyOf(packetExchange(data), packetToken(data));
    for (const [sock, keys] of this.clients) if (keys.has(key)) sock.send(data);
  }

  private shutdown(): void {
    this.linger = null;
    if (this.clients.size > 0) return;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const link = this.link;
    this.link = null;
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    this.subscribed = new Set();
    this.state = "down";
    link?.close();
  }
}
