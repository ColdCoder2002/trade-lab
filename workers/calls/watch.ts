// F&O calls watcher, the pure part (no Cloudflare APIs, tested with fakes).
// A Durable Object wakes every minute in market hours. Just after each 5-minute close it asks
// our API to run the strategies (the call arrives ~3 s after the candle). While a call is
// open it holds Angel's socket for Nifty only and posts the tick that crosses the call's stop
// or target. With no socket, the minute alarm asks the API to check 1-minute candles instead.

import { MODE, parseTick, request } from "../../lib/relay/packet";
import type { Creds } from "../live/ticket";

export const NIFTY = "99926000";
export const NIFTY_EXCHANGE = 1;
export const RUN_DELAY_S = 3; // after the minute: Angel has the closed candle
const IST_OFFSET_MS = 330 * 60_000;
const OPEN_MIN = 9 * 60 + 15;
const CLOSE_MIN = 15 * 60 + 36; // a little after 15:30 for the last checks

export type Watch = { id: number; side: "CE" | "PE"; stop: number; target: number };
export type RunIn = { tick?: number; backup?: boolean; ticket?: boolean };
export type RunOut = { active: boolean; watch: Watch[]; ticket?: string | null };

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

/** Calls whose stop or target this Nifty price reached. */
export function crossed(watch: Watch[], price: number): Watch[] {
  return watch.filter((w) =>
    w.side === "CE" ? price <= w.stop || price >= w.target : price >= w.stop || price <= w.target,
  );
}

export class Watcher {
  watch: Watch[] = [];
  sleepDay = "";
  failures = 0;
  private link: AngelLink | null = null;
  private connecting = false;
  private sent = new Set<number>(); // calls whose crossing was posted already

  constructor(private deps: Deps) {}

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
      return null;
    }
    if (this.sleepDay === dayOf(now)) return nextAlarm(now);
    const five = atFiveClose(now);
    const blind = this.watch.length > 0 && !this.link;
    if (five || blind) {
      await this.post({ backup: false, ticket: this.watch.length > 0 && !this.link });
    }
    return nextAlarm(now);
  }

  async post(body: RunIn): Promise<void> {
    let res: RunOut;
    try {
      res = await this.deps.run(body);
    } catch {
      this.failures += 1;
      return;
    }
    this.failures = 0;
    this.watch = res.watch;
    const open = new Set(res.watch.map((w) => w.id));
    for (const id of [...this.sent]) if (!open.has(id)) this.sent.delete(id);
    if (!res.active && res.watch.length === 0) this.sleepDay = dayOf(this.deps.now());
    if (res.watch.length === 0) this.close();
    else if (!this.link && res.ticket) await this.connect(res.ticket);
    else if (!this.link && !body.ticket) await this.post({ ticket: true });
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
      link.send(request(1, MODE.ltp, { [NIFTY_EXCHANGE]: [NIFTY] }));
    } finally {
      this.connecting = false;
    }
  }

  onMessage(data: string | ArrayBuffer): void {
    if (typeof data === "string") return;
    const t = parseTick(data);
    if (!t || t.token !== NIFTY) return;
    const hit = crossed(this.watch, t.ltp).filter((w) => !this.sent.has(w.id));
    if (hit.length === 0) return;
    hit.forEach((w) => this.sent.add(w.id));
    void this.post({ tick: t.ltp });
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
