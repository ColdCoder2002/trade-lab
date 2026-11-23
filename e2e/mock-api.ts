import type { Page, Request } from "@playwright/test";

export type Me = { client_code: string; name: string };

export const OWNER: Me = { client_code: "OWNER1", name: "Test Owner" };

type Options = {
  /** Signed-in user at page load; null means guest. */
  user?: Me | null;
  /** Login reply: a user on success, or an error message. */
  login?: Me | { error: string; status: number };
};

const INSTRUMENTS = [
  { symbol: "RELIANCE", name: "Reliance Industries Ltd.", kind: "EQ", industry: "Oil Gas" },
  { symbol: "TCS", name: "Tata Consultancy Services Ltd.", kind: "EQ", industry: "IT" },
  { symbol: "NIFTY50", name: "Nifty 50", kind: "INDEX", industry: "" },
  { symbol: "BANKNIFTY", name: "Nifty Bank", kind: "INDEX", industry: "" },
];

function quote(symbol: string, pct: number) {
  const i = INSTRUMENTS.find((x) => x.symbol === symbol) ?? INSTRUMENTS[0];
  const prev = 1000;
  const ltp = prev * (1 + pct / 100);
  return {
    ...i,
    ltp: ltp.toFixed(2),
    open: "1000.00",
    high: (ltp + 5).toFixed(2),
    low: "990.00",
    prev_close: "1000.00",
    change: (ltp - prev).toFixed(2),
    change_pct: pct.toFixed(2),
  };
}

function candles(n: number, stepSec: number) {
  const start = Math.floor(Date.UTC(2026, 0, 1) / 1000);
  return Array.from({ length: n }, (_, i) => {
    const c = 1000 + Math.sin(i / 5) * 30 + i;
    return {
      t: start + i * stepSec,
      o: (c - 2).toFixed(2),
      h: (c + 6).toFixed(2),
      l: (c - 6).toFixed(2),
      c: c.toFixed(2),
      v: 1000 + i,
    };
  });
}

/** Mocks every /api call so the UI can be tested without Angel or a DB. */
export async function mockApi(page: Page, opts: Options = {}): Promise<Request[]> {
  let user = opts.user ?? null;
  let recent: string[] = [];
  let lists = [{ id: 1, name: "My watchlist", symbols: [] as string[] }];
  let drawings: unknown[] = [];
  await page.route("**/s3.tradingview.com/**", (route) => route.abort());
  const calls: Request[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    calls.push(req);
    const url = new URL(req.url());
    const path = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const time_ist = "2026-11-23T10:00:00+05:30";

    if (path === "/api/auth/me") {
      return user ? json(200, user) : json(401, { error: { code: "not_logged_in", message: "x" } });
    }
    if (path === "/api/auth/login") {
      const reply = opts.login ?? OWNER;
      if ("error" in reply) return json(reply.status, { error: { code: "e", message: reply.error } });
      user = reply;
      return json(200, reply);
    }
    if (path === "/api/auth/logout") {
      user = null;
      return route.fulfill({ status: 204 });
    }
    if (!user) return json(401, { error: { code: "not_logged_in", message: "Please log in." } });

    if (path === "/api/market/overview") {
      return json(200, {
        indices: [quote("NIFTY50", 0.8), quote("BANKNIFTY", -0.4)],
        gainers: [quote("RELIANCE", 2.1)],
        losers: [quote("TCS", -1.3)],
        heatmap: [
          { symbol: "RELIANCE", name: "Reliance", industry: "Oil Gas", ltp: "1021.00", change_pct: "2.10", weight: 60, approx: false },
          { symbol: "TCS", name: "TCS", industry: "IT", ltp: "987.00", change_pct: "-1.30", weight: 40, approx: true },
        ],
        weights_as_of: "2026-09-30",
        weights_source: "test",
        time_ist,
      });
    }
    if (path === "/api/recent") {
      if (req.method() === "POST") {
        const { symbol } = req.postDataJSON() as { symbol: string };
        recent = [symbol, ...recent.filter((s) => s !== symbol)];
      }
      return json(200, recent);
    }
    if (path === "/api/quotes") {
      const syms = (url.searchParams.get("symbols") ?? "").split(",");
      return json(200, { quotes: syms.map((s, i) => quote(s, i % 2 ? -0.5 : 1.2)), time_ist });
    }
    if (path === "/api/search") {
      const q = (url.searchParams.get("q") ?? "").toUpperCase();
      return json(200, INSTRUMENTS.filter((i) => i.symbol.includes(q) || i.name.toUpperCase().includes(q)));
    }
    if (path.startsWith("/api/instruments/")) {
      const sym = decodeURIComponent(path.split("/").pop() ?? "");
      const i = INSTRUMENTS.find((x) => x.symbol === sym);
      return i
        ? json(200, { ...i, indices: i.kind === "EQ" ? ["NIFTY50"] : [], cached: true })
        : json(404, { error: { code: "unknown_symbol", message: `Unknown symbol: ${sym}` } });
    }
    if (path === "/api/candles") {
      const interval = url.searchParams.get("interval") ?? "1d";
      const range = url.searchParams.get("range") ?? "5y";
      const step = interval === "5m" ? 300 : interval === "15m" ? 900 : interval.endsWith("h") ? 3600 : 86400;
      return json(200, {
        symbol: url.searchParams.get("symbol"),
        name: "Mock",
        interval: range === "1d" ? "5m" : interval,
        range,
        candles: candles(260, step),
      });
    }
    if (path === "/api/indices") {
      return json(200, [
        { symbol: "NIFTY50", name: "Nifty 50", kind: "broad", members: 2 },
        { symbol: "BANKNIFTY", name: "Nifty Bank", kind: "sector", members: 0 },
      ]);
    }
    if (path.startsWith("/api/indices/") && path.endsWith("/heatmap")) {
      return json(200, {
        index: "NIFTY50",
        cells: [
          { symbol: "RELIANCE", name: "Reliance", industry: "Oil Gas", ltp: "1021.00", change_pct: "2.10", weight: 60, approx: false },
          { symbol: "TCS", name: "TCS", industry: "IT", ltp: "987.00", change_pct: "-1.30", weight: 40, approx: true },
        ],
        weights_as_of: "2026-09-30",
        weights_source: "test",
        time_ist,
      });
    }
    if (path === "/api/watchlists") return json(200, lists);
    const item = path.match(/^\/api\/watchlists\/(\d+)\/items(?:\/(.+))?$/);
    if (item) {
      const id = Number(item[1]);
      lists = lists.map((l) => {
        if (l.id !== id) return l;
        if (req.method() === "POST") {
          const { symbol } = req.postDataJSON() as { symbol: string };
          return l.symbols.includes(symbol) ? l : { ...l, symbols: [...l.symbols, symbol] };
        }
        if (req.method() === "DELETE") return { ...l, symbols: l.symbols.filter((x) => x !== decodeURIComponent(item[2] ?? "")) };
        return l;
      });
      return json(200, lists.find((l) => l.id === id));
    }
    if (path.startsWith("/api/drawings/")) {
      if (req.method() === "PUT") drawings = (req.postDataJSON() as { items: unknown[] }).items;
      return json(200, { items: drawings });
    }
    if (path.startsWith("/api/indices/") && path.endsWith("/members")) {
      return json(200, INSTRUMENTS.filter((i) => i.kind === "EQ"));
    }
    if (path.startsWith("/api/backtest/")) {
      return json(409, { error: { code: "not_enough_data", message: "Not enough data yet." } });
    }
    return json(404, { error: { code: "not_found", message: "Not mocked" } });
  });
  return calls;
}
