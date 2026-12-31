// Cloudflare Worker + Durable Object: the F&O calls watcher (Phase 5.1 step 5).
// The cron below runs every minute Mon-Fri; in market hours it makes sure the one watcher
// (a Durable Object) has its minute alarm set. If the watcher cannot be reached, the cron
// asks our API itself (the 1-minute backup, flagged so the owner gets a notice).
// Secrets: CRON_SECRET (same as the API), RELAY_KEY (same as the API and the live relay).

import { ANGEL_WS, angelHeaders } from "../live/index";
import { importKey, openTicket } from "../live/ticket";
import { inSession, Watcher, type AngelEvents, type AngelLink, type RunIn, type RunOut } from "./watch";

export interface Env {
  WATCHER: DurableObjectNamespace;
  API_URL: string; // https://trade-lab-nse.vercel.app
  CRON_SECRET: string;
  RELAY_KEY: string;
}

type DurableObjectNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request | string, init?: RequestInit): Promise<Response> };
};
type DurableObjectState = {
  storage: { setAlarm(ms: number): Promise<void>; getAlarm(): Promise<number | null>; deleteAlarm(): Promise<void> };
};

const PING_MS = 10_000;

export async function runApi(env: Env, body: RunIn, fetchFn: typeof fetch = fetch): Promise<RunOut> {
  const res = await fetchFn(`${env.API_URL}/api/cron/fno/calls/run`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CRON_SECRET}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return (await res.json()) as RunOut;
}

type Socket = Pick<WebSocket, "addEventListener" | "send" | "close" | "binaryType"> & { accept(): void };

/** Cloudflare gives binary messages as Blob by default; the ticks are read from an ArrayBuffer. */
export function link(ws: Socket, events: AngelEvents): AngelLink {
  ws.binaryType = "arraybuffer";
  ws.accept();
  ws.addEventListener("message", (e) => events.message((e as MessageEvent).data as string | ArrayBuffer));
  ws.addEventListener("close", () => events.closed());
  ws.addEventListener("error", () => events.closed());
  return { send: (d) => ws.send(d), close: () => ws.close() };
}

async function dial(creds: Parameters<typeof angelHeaders>[0], events: AngelEvents): Promise<AngelLink | null> {
  const res = await fetch(ANGEL_WS, { headers: angelHeaders(creds) });
  const ws = (res as Response & { webSocket?: Socket }).webSocket;
  return ws ? link(ws, events) : null;
}

export class CallWatcher {
  private watcher: Watcher;
  private ping: ReturnType<typeof setInterval> | null = null;

  constructor(
    private state: DurableObjectState,
    env: Env,
  ) {
    this.watcher = new Watcher({
      run: (body) => runApi(env, body),
      dial,
      open: async (ticket) => openTicket(ticket, await importKey(env.RELAY_KEY)),
      now: () => Date.now(),
    });
  }

  /** /ensure (the cron, every minute) and /wake (a strategy was switched on). */
  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/wake") this.watcher.wake();
    if ((await this.state.storage.getAlarm()) === null && inSession(Date.now())) {
      await this.state.storage.setAlarm(Date.now() + 1000);
    }
    return Response.json({ socket: this.watcher.socketUp, watch: this.watcher.watch.length + this.watcher.pairs.length });
  }

  async alarm(): Promise<void> {
    const next = await this.watcher.alarm();
    if (this.watcher.socketUp && !this.ping) this.ping = setInterval(() => this.watcher.ping(), PING_MS);
    if (!this.watcher.socketUp && this.ping) {
      clearInterval(this.ping);
      this.ping = null;
    }
    if (next !== null) await this.state.storage.setAlarm(next);
  }
}

function authorized(req: Request, env: Env): boolean {
  return req.headers.get("Authorization") === `Bearer ${env.CRON_SECRET}`;
}

const worker = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method !== "POST" || url.pathname !== "/wake" || !authorized(req, env)) {
      return new Response("not found", { status: 404 });
    }
    const stub = env.WATCHER.get(env.WATCHER.idFromName("nifty"));
    return stub.fetch("https://watcher/wake", { method: "POST" });
  },

  async scheduled(_event: { cron: string }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
    if (!inSession(Date.now())) return;
    const stub = env.WATCHER.get(env.WATCHER.idFromName("nifty"));
    ctx.waitUntil(
      stub.fetch("https://watcher/ensure", { method: "POST" }).catch(() => runApi(env, { backup: true })),
    );
  },
};

export default worker;
