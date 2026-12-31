// F&O calls watcher, the pure part (no Cloudflare APIs, tested with fakes).
// A Durable Object wakes every minute in market hours. Just after each 5-minute close it asks
// our API to run the strategies (the call arrives ~3 s after the candle). While a call or a
// watch signal is running it holds Angel's socket for Nifty only and posts the tick that
// crosses its stop or target. A straddle / strangle has no Nifty level: both options are
// streamed, the best combined price is kept here and the fall to its floor is posted. With no socket, the minute alarm asks the API to check 1-minute candles instead.

import { pairFloor } from "../../lib/fno/pair";
import { EXCHANGE, MODE, parseTick, request } from "../../lib/relay/packet";
import type { Creds } from "../live/ticket";

export const NIFTY = "99926000";
export const NIFTY_EXCHANGE = 1;
export const RUN_DELAY_S = 3; // after the minute: Angel has the closed candle
export const RETRY_MS = 5000; // a crossing the API could not act on is posted again after this
const IST_OFFSET_MS = 330 * 60_000;
const OPEN_MIN = 9 * 60 + 15;
const CLOSE_MIN = 15 * 60 + 36; // a little after 15:30 for the last checks

/** `kind` is missing from an older API: a call. */
export type Watch = { kind?: "call" | "watch"; id: number; side: "CE" | "PE"; stop: number; target: number };
/** A running straddle / strangle (decimals arrive as text). `pairs` is missing from an older API. */
export type Pair = { id: number; tokens: string[]; entry: Num; peak: Num; stop_pct: Num; arm_pct: Num; give_pct: Num };
type Num = number | string;
export type PairSeen = { id: number; peak: number; last?: number };
export type RunIn = { tick?: number; backup?: boolean; ticket?: boolean; pairs?: PairSeen[] };
export type RunOut = { active: boolean; watch: Watch[]; pairs?: Pair[]; ticket?: string | null };

export type AngelLink = { send: (data: string) => void; close: () => void };
export type AngelEvents = { message: (data: string | ArrayBuffer) => void; closed: () => void };

export type Deps = {
  run: (body: RunIn) => Promise<RunOut>;
  /** Angel's socket for these tokens; null when refused. */
  dial: (creds: Creds, events: AngelEvents) => Promise<AngelLink | null>;
  open: (ticket: string) => Promise<Creds | null>;
  now: () => number;
};

function ist(ms: number): { day: string; weekday: number; minute: number; second: number } {
  const d = new Date(ms + IST_OFFSET_MS);
  return {
    day: d.toISOString().slice(0, 10),
    weekday: d.getUTCDay(),
    minute: d.getUTCHours() * 60 + d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/** Mon-Fri 09:15-15:36 IST (NSE holidays: the API says "not active" and the watcher sleeps). */
export function inSession(ms: number): boolean {
  const t = ist(ms);
  return t.weekday >= 1 && t.weekday <= 5 && t.minute >= OPEN_MIN && t.minute <= CLOSE_MIN;
}

/** The first seconds after a 5-minute close (09:20, 09:25 ... 15:30). */
export function atFiveClose(ms: number): boolean {
  const t = ist(ms);
  return t.minute > OPEN_MIN && (t.minute - OPEN_MIN) % 5 === 0 && t.second < 50;
}

/** The next minute, RUN_DELAY_S seconds in. */
export function nextAlarm(ms: number): number {
  return Math.floor(ms / 60_000) * 60_000 + 60_000 + RUN_DELAY_S * 1000;
}

export function dayOf(ms: number): string {
  return ist(ms).day;
}

const keyOf = (w: Watch) => `${w.kind ?? "call"}:${w.id}`;

/** Calls and signals whose stop or target this Nifty price reached. */
export function crossed(watch: Watch[], price: number): Watch[] {
  return watch.filter((w) =>
    w.side === "CE" ? price <= w.stop || price >= w.target : price >= w.stop || price <= w.target,
  );
}

const round = (v: number) => Math.round(v * 100) / 100;

export class Watcher {
  watch: Watch[] = [];
  pairs: Pair[] = [];
  private peaks = new Map<number, number>(); // by pair id
  private prices = new Map<string, number>(); // the options' last prices
  private asked = new Set<string>(); // options the socket streams
  sleepDay = "";
  failures = 0;
  private link: AngelLink | null = null;
  private connecting = false;
  private sent = new Set<string>(); // crossings being posted now
  private retryAt = 0;

  constructor(private deps: Deps) {}

  /** Anything to follow with live prices. */
  get busy(): boolean {
    return this.watch.length + this.pairs.length > 0;
  }

  get socketUp(): boolean {
    return this.link !== null;
  }

  /** A switch was turned on: stop sleeping today. */
  wake(): void {
    this.sleepDay = "";
  }

  /** The minute alarm; returns when to wake next (null = not today). */
  async alarm(): Promise<number | null> {
    const now = this.deps.now();
    if (!inSession(now)) {
      this.close();
      this.watch = [];
      this.setPairs([]);
      return null;
    }
    if (this.sleepDay === dayOf(now)) return nextAlarm(now);
    const five = atFiveClose(now);
    const blind = this.busy && !this.link;
    if (five || blind) {
      await this.post({ backup: false, ticket: this.busy && !this.link });
    }
    return nextAlarm(now);
  }

  async post(body: RunIn): Promise<void> {
    let res: RunOut;
    try {
      res = await this.deps.run(this.pairs.length > 0 ? { pairs: this.seen(), ...body } : body);
    } catch {
      this.failures += 1;
      return;
    }
    this.failures = 0;
    this.watch = res.watch;
    this.setPairs(res.pairs ?? []);
    if (!res.active && !this.busy) this.sleepDay = dayOf(this.deps.now());
    if (!this.busy) this.close();
    else if (!this.link && res.ticket) await this.connect(res.ticket);
    else if (!this.link && !body.ticket) await this.post({ ticket: true });
    this.stream();
  }

  private setPairs(pairs: Pair[]): void {
    this.pairs = pairs;
    this.peaks = new Map(pairs.map((p) => [p.id, Math.max(Number(p.peak), this.peaks.get(p.id) ?? 0)]));
  }

  private seen(): PairSeen[] {
    return this.pairs.map((p) => ({ id: p.id, peak: round(this.peaks.get(p.id) ?? Number(p.peak)) }));
  }

  /** Ask the open socket for the pairs' options it does not stream yet. */
  private stream(): void {
    const fresh = this.pairs.flatMap((p) => p.tokens).filter((t) => !this.asked.has(t));
    if (!this.link || fresh.length === 0) return;
    fresh.forEach((t) => this.asked.add(t));
    this.link.send(request(1, MODE.ltp, { [EXCHANGE.nse_fo]: fresh }));
  }

  private async connect(ticket: string): Promise<void> {
    if (this.connecting) return;
    this.connecting = true;
    try {
      const creds = await this.deps.open(ticket);
      if (!creds) return;
      const link = await this.deps.dial(creds, {
        message: (data) => this.onMessage(data),
        closed: () => {
          if (this.link === link) this.link = null;
        },
      });
      if (!link) return;
      this.link = link;
      this.asked.clear();
      this.prices.clear();
      link.send(request(1, MODE.ltp, { [NIFTY_EXCHANGE]: [NIFTY] }));
    } finally {
      this.connecting = false;
    }
  }

  onMessage(data: string | ArrayBuffer): void {
    if (typeof data === "string") return;
    const t = parseTick(data);
    if (!t) return;
    if (t.token !== NIFTY) return this.onOption(t.token, t.ltp);
    if (this.deps.now() < this.retryAt) return;
    const hit = crossed(this.watch, t.ltp).filter((w) => !this.sent.has(keyOf(w)));
    if (hit.length > 0) void this.postHit(hit.map(keyOf), t.ltp);
  }

  /** A pair's price is both options added up: keep the best one, post the fall to its floor. */
  private onOption(token: string, ltp: number): void {
    if (ltp <= 0) return;
    this.prices.set(token, ltp);
    const hits: PairSeen[] = [];
    for (const p of this.pairs) {
      const legs = p.tokens.includes(token) ? p.tokens.map((x) => this.prices.get(x)) : [];
      if (legs.length === 0 || legs.some((v) => v === undefined)) continue;
      const value = round(legs.reduce<number>((a, v) => a + v!, 0));
      const peak = Math.max(value, this.peaks.get(p.id) ?? 0);
      this.peaks.set(p.id, peak);
      const rule = { stop_pct: Number(p.stop_pct), arm_pct: Number(p.arm_pct), give_pct: Number(p.give_pct) };
      if (value <= pairFloor(Number(p.entry), peak, rule)) hits.push({ id: p.id, peak: round(peak), last: value });
    }
    if (this.deps.now() < this.retryAt) return;
    const due = hits.filter((h) => !this.sent.has(`pair:${h.id}`));
    if (due.length > 0) void this.postFall(due);
  }

  private async postFall(hits: PairSeen[]): Promise<void> {
    const ids = hits.map((h) => h.id);
    ids.forEach((id) => this.sent.add(`pair:${id}`));
    await this.post({ pairs: this.seen().map((s) => hits.find((h) => h.id === s.id) ?? s) });
    ids.forEach((id) => this.sent.delete(`pair:${id}`));
    if (this.pairs.some((p) => ids.includes(p.id))) this.retryAt = this.deps.now() + RETRY_MS;
  }

  /** Posts a crossing once; if it is still open afterwards (the API failed), later ticks try again. */
  private async postHit(keys: string[], tick: number): Promise<void> {
    keys.forEach((k) => this.sent.add(k));
    await this.post({ tick });
    keys.forEach((k) => this.sent.delete(k));
    if (this.watch.some((w) => keys.includes(keyOf(w)))) this.retryAt = this.deps.now() + RETRY_MS;
  }

  ping(): void {
    this.link?.send("ping");
  }

  close(): void {
    const link = this.link;
    this.link = null;
    link?.close();
  }
}
