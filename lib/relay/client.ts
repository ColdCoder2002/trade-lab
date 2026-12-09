/** Browser side of the live line: one Angel WebSocket per tab (through our Cloudflare Worker),
 * shared by every component on the page. Status "up" means the line is open; anything else
 * means "keep polling". */

import { keyOf, MODE, parseTick, request, type Tick, type Want } from "./packet";

export type RelayStatus = "off" | "connecting" | "up" | "down";
export type TicketInfo = { url: string; ticket: string };
/** null: the line is not available for this user (not set up / not logged in). */
export type GetTicket = () => Promise<TicketInfo | null>;
export type Mode = (typeof MODE)[keyof typeof MODE];
type WsCtor = new (url: string, protocols: string[]) => WebSocket;

export const CLOSE_AFTER_MS = 5_000; // keep the line briefly when the last subscriber leaves
export const PING_MS = 10_000; // Angel drops a silent line
const MAX_BACKOFF_MS = 30_000;
const SLOW_RETRY_MS = 5 * 60_000; // after many failures (e.g. Angel refuses): rarely, to spare quotas
const SLOW_AFTER = 5;
const UNAVAILABLE_RETRY_MS = 60_000;

export function retryDelay(failures: number): number {
  if (failures >= SLOW_AFTER) return SLOW_RETRY_MS;
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, failures - 1));
}

function group(keys: Iterable<string>): Want {
  const out: Record<number, string[]> = {};
  for (const k of keys) {
    const [ex, token] = k.split(":");
    (out[Number(ex)] ??= []).push(token);
  }
  return out;
}

export class RelayClient {
  private ws: WebSocket | null = null;
  private status: RelayStatus = "off";
  private failures = 0;
  /** key -> how many subscribers want each mode */
  private wanted = new Map<string, Map<Mode, number>>();
  /** what Angel is sending on the open line: key -> mode */
  private sent = new Map<string, Mode>();
  private latest = new Map<string, Tick>();
  private keyListeners = new Map<string, Set<() => void>>();
  private statusListeners = new Set<() => void>();
  private retry: ReturnType<typeof setTimeout> | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private connecting = false;

  constructor(
    private getTicket: GetTicket,
    private Ws: WsCtor = WebSocket,
  ) {}

  getStatus = (): RelayStatus => this.status;
  tick = (key: string): Tick | undefined => this.latest.get(key);

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  /** Ticks for these keys ("exchange:token") in at least `mode`, until the returned function runs.
   * A token wanted in several modes is asked once, in the fullest one. */
  subscribe(keys: string[], mode: Mode, fn: () => void): () => void {
    for (const k of keys) {
      const modes = this.wanted.get(k) ?? new Map<Mode, number>();
      modes.set(mode, (modes.get(mode) ?? 0) + 1);
      this.wanted.set(k, modes);
      let set = this.keyListeners.get(k);
      if (!set) this.keyListeners.set(k, (set = new Set()));
      set.add(fn);
    }
    this.changed();
    return () => {
      for (const k of keys) {
        const modes = this.wanted.get(k);
        const n = (modes?.get(mode) ?? 1) - 1;
        if (modes && n > 0) modes.set(mode, n);
        else modes?.delete(mode);
        if (modes && modes.size === 0) this.wanted.delete(k);
        this.keyListeners.get(k)?.delete(fn);
      }
      this.changed();
    };
  }

  private setStatus(s: RelayStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.statusListeners.forEach((fn) => fn());
  }

  private changed(): void {
    if (this.wanted.size === 0) {
      if (!this.idle && this.ws) this.idle = setTimeout(() => this.close(), CLOSE_AFTER_MS);
      return;
    }
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (this.ws?.readyState === 1) this.sync();
    else void this.connect();
  }

  /** Tell Angel the difference between what it sends and what the page wants now. */
  private sync(): void {
    const target = new Map<string, Mode>();
    for (const [k, modes] of this.wanted) target.set(k, Math.max(...modes.keys()) as Mode);
    const drop = new Map<Mode, string[]>();
    const add = new Map<Mode, string[]>();
    for (const [k, m] of this.sent) {
      if (target.get(k) !== m) drop.set(m, [...(drop.get(m) ?? []), k]);
    }
    for (const [k, m] of target) {
      if (this.sent.get(k) !== m) add.set(m, [...(add.get(m) ?? []), k]);
    }
    for (const [m, keys] of drop) this.ws?.send(request(0, m, group(keys)));
    for (const [m, keys] of add) this.ws?.send(request(1, m, group(keys)));
    this.sent = target;
  }

  private async connect(): Promise<void> {
    if (this.connecting || this.ws || this.retry) return;
    this.connecting = true;
    this.setStatus("connecting");
    let info: TicketInfo | null = null;
    try {
      info = await this.getTicket();
    } catch {
      this.connecting = false;
      this.lost();
      return;
    }
    this.connecting = false;
    if (!info) {
      this.setStatus("off"); // pages keep polling
      this.retry = setTimeout(() => {
        this.retry = null;
        if (this.wanted.size > 0) void this.connect();
      }, UNAVAILABLE_RETRY_MS);
      return;
    }
    if (this.wanted.size === 0) {
      this.setStatus("off");
      return;
    }
    const ws = new this.Ws(info.url, ["tl.v1", info.ticket]);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      this.failures = 0;
      this.sent = new Map();
      this.sync();
      this.ping = setInterval(() => ws.send("ping"), PING_MS);
      this.setStatus("up");
    };
    ws.onmessage = (e: MessageEvent) => this.message(e.data as string | ArrayBuffer);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
      this.lost();
    };
  }

  private message(data: string | ArrayBuffer): void {
    if (typeof data === "string") return; // "pong" or a notice from Angel
    const t = parseTick(data);
    if (!t) return;
    const key = keyOf(t.exchange, t.token);
    // a smaller packet keeps the fuller fields seen before
    this.latest.set(key, { ...this.latest.get(key), ...t });
    this.keyListeners.get(key)?.forEach((fn) => fn());
  }

  private stopPing(): void {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
  }

  private lost(): void {
    this.sent = new Map();
    this.setStatus("down");
    if (this.wanted.size === 0) return;
    this.failures += 1;
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.connect();
    }, retryDelay(this.failures));
  }

  private close(): void {
    this.idle = null;
    if (this.wanted.size > 0) return;
    const ws = this.ws;
    this.ws = null;
    this.stopPing();
    this.sent = new Map();
    ws?.close(1000);
    this.setStatus("off");
  }
}
