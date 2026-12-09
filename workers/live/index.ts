// Cloudflare Worker: the browser's live line to Angel, so pages stop polling our API.
// It checks the ticket and the site, opens Angel's WebSocket with the user's own tokens in
// headers (never in a URL) and hands that socket to the browser. Ticks then flow through
// Cloudflare's network without running this code, so they cost nothing per message.

import { importKey, openTicket, PROTOCOL, ticketFromProtocols, type Creds } from "./ticket";

export const ANGEL_WS = "https://smartapisocket.angelone.in/smart-stream";

export interface Env {
  RELAY_KEY: string; // base64, 32 bytes; same value as the API's RELAY_KEY
  ALLOWED_ORIGINS: string; // comma separated
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
/** Open Angel's socket for these credentials and answer the browser's upgrade with it. */
export type Dial = (creds: Creds) => Promise<Response>;

export function originAllowed(origin: string | null, allowed: string): boolean {
  if (!origin) return false;
  return allowed
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
    .includes(origin);
}

export function angelHeaders(creds: Creds): Record<string, string> {
  return {
    Upgrade: "websocket",
    Authorization: `Bearer ${creds.j}`,
    "x-api-key": creds.k,
    "x-client-code": creds.c,
    "x-feed-token": creds.f,
  };
}

export function makeDial(fetchFn: Fetch = fetch): Dial {
  return async (creds) => {
    const res = await fetchFn(ANGEL_WS, { headers: angelHeaders(creds) });
    const socket = (res as Response & { webSocket?: unknown }).webSocket;
    // Angel refused (expired login, bad key) or is down: the page keeps polling
    if (!socket) return new Response("angel refused", { status: 502 });
    return new Response(null, {
      status: 101,
      webSocket: socket,
      headers: { "Sec-WebSocket-Protocol": PROTOCOL },
    } as ResponseInit);
  };
}

let keyCache: { raw: string; key: CryptoKey } | null = null;

async function relayKey(env: Env): Promise<CryptoKey> {
  if (keyCache?.raw !== env.RELAY_KEY) keyCache = { raw: env.RELAY_KEY, key: await importKey(env.RELAY_KEY) };
  return keyCache.key;
}

export async function handle(req: Request, env: Env, dial: Dial = makeDial()): Promise<Response> {
  const url = new URL(req.url);
  if (url.pathname === "/health") return new Response("ok");
  if (url.pathname !== "/ws") return new Response("not found", { status: 404 });
  if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("expected a websocket", { status: 426 });
  if (!originAllowed(req.headers.get("Origin"), env.ALLOWED_ORIGINS)) return new Response("forbidden", { status: 403 });
  const ticket = ticketFromProtocols(req.headers.get("Sec-WebSocket-Protocol"));
  const creds = ticket ? await openTicket(ticket, await relayKey(env)) : null;
  if (!creds) return new Response("unauthorized", { status: 401 });
  return dial(creds);
}

const worker = { fetch: (req: Request, env: Env) => handle(req, env) };
export default worker;
