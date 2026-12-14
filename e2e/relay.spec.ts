import { expect, test, type WebSocketRoute } from "@playwright/test";

import { makePacket } from "../lib/relay/packet-fixture";
import { mockApi, OWNER } from "./mock-api";

// Wednesday 9 Dec 2026, 10:30 IST: market open
const MARKET_OPEN = new Date("2026-12-09T05:00:00Z");
const RELAY = "ws://relay.test/ws";

test("stock price moves with relay ticks and our API is not polled meanwhile", async ({ page }) => {
  await page.clock.install({ time: MARKET_OPEN });
  const calls = await mockApi(page, { user: OWNER });
  await page.route("**/api/live/ticket", (r) =>
    r.fulfill({ json: { url: RELAY, ticket: "T", expires_at: "2026-12-09T05:01:00Z" } }),
  );
  let relay: WebSocketRoute | null = null;
  const wants: unknown[] = [];
  await page.routeWebSocket(RELAY, (ws) => {
    relay = ws;
    ws.onMessage((m) => {
      if (m === "ping") return ws.send("pong");
      wants.push(JSON.parse(String(m)));
    });
  });

  await page.goto("/stock/RELIANCE");
  await expect(page.getByRole("heading", { name: "Reliance Industries Ltd." })).toBeVisible();
  await expect.poll(() => wants.length).toBeGreaterThan(0);
  // Angel's own subscribe request: RELIANCE's token on NSE (exchange 1), quote packets (mode 2);
  // the header strip may ask for more tokens in the same request
  type Want = { correlationID: string; action: number; params: { mode: number; tokenList: { exchangeType: number; tokens: string[] }[] } };
  await expect
    .poll(() => (wants as Want[]).some((w) => w.correlationID === "tl" && w.action === 1 && w.params.mode === 2 && w.params.tokenList.some((t) => t.exchangeType === 1 && t.tokens.includes("1000"))))
    .toBe(true);

  const tick = (ltp: number) =>
    relay!.send(Buffer.from(makePacket({ mode: 2, exchange: 1, token: "1000", ltp, ohlc: [1000, 1300, 990, 1000] })));
  tick(1234.5);
  await page.clock.runFor(500);
  await expect(page.getByText("1,234.50").first()).toBeVisible();

  // while ticks flow, the 3 s quote polling does not reach our API
  const quoteCalls = () => calls.filter((c) => c.url().includes("/api/quotes?symbols=RELIANCE")).length;
  const before = quoteCalls();
  for (let i = 0; i < 4; i++) {
    tick(1235 + i);
    await page.clock.runFor(3000);
  }
  expect(quoteCalls()).toBe(before);
  await expect(page.getByText("1,238.00").first()).toBeVisible();
});

test("home top movers move with ticks", async ({ page }) => {
  await page.clock.install({ time: MARKET_OPEN });
  await mockApi(page, { user: OWNER });
  await page.route("**/api/live/ticket", (r) =>
    r.fulfill({ json: { url: RELAY, ticket: "T", expires_at: "2026-12-09T05:01:00Z" } }),
  );
  let relay: WebSocketRoute | null = null;
  await page.routeWebSocket(RELAY, (ws) => {
    relay = ws;
    ws.onMessage((m) => m === "ping" && ws.send("pong"));
  });
  await page.goto("/");
  const movers = page.getByRole("region", { name: "Top movers" });
  await expect(movers.getByRole("link", { name: /RELIANCE Ltd\./ })).toBeVisible();
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toHaveCount(0);
  await expect.poll(() => relay !== null).toBe(true);

  // TCS (token 1001, previous close 1000) jumps 10%: it becomes a gainer
  relay!.send(Buffer.from(makePacket({ mode: 1, exchange: 1, token: "1001", ltp: 1100 })));
  await page.clock.runFor(500);
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toBeVisible();
  await expect(movers.getByRole("link", { name: /TCS Ltd\. 1,100\.00/ })).toBeVisible();
});

test("F&O page: index and option premiums move with ticks, snapshot polling stops", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop chain");
  await page.clock.install({ time: MARKET_OPEN });
  const calls = await mockApi(page, { user: OWNER });
  await page.route("**/api/live/ticket", (r) =>
    r.fulfill({ json: { url: RELAY, ticket: "T", expires_at: "2026-12-09T05:01:00Z" } }),
  );
  let relay: WebSocketRoute | null = null;
  const wants: { params: { mode: number; tokenList: { exchangeType: number; tokens: string[] }[] } }[] = [];
  await page.routeWebSocket(RELAY, (ws) => {
    relay = ws;
    ws.onMessage((m) => (m === "ping" ? ws.send("pong") : wants.push(JSON.parse(String(m)))));
  });
  await page.goto("/fno");
  const strip = page.getByTestId("fno-strip");
  await expect(strip).toContainText("25,893.25");
  // snap packets (OI + depth) for the index and every option of the window; the tape and
  // the Nifty chart ask for their own quotes on the same line
  await expect.poll(() => wants.some((w) => w.params.mode === 3)).toBe(true);
  const sub = wants.find((w) => w.params.mode === 3)!.params;
  expect(sub.tokenList.find((x) => x.exchangeType === 1)?.tokens).toContain("99926000");
  expect(sub.tokenList.find((x) => x.exchangeType === 2)?.tokens).toContain("1010");

  const lv = (price: number, buy: boolean) => ({ buy, qty: 650, price, orders: 3 });
  relay!.send(Buffer.from(makePacket({ mode: 3, exchange: 1, token: "99926000", ltp: 25910.5 })));
  relay!.send(Buffer.from(makePacket({ mode: 3, exchange: 2, token: "1010", ltp: 150, oi: 4_000_000, levels: [lv(149.95, true), lv(150.05, false)] })));
  await page.clock.runFor(600);
  await expect(strip).toContainText("25,910.50");
  await expect(page.getByTestId("chain-ce-25900")).toContainText("150.00");

  const snaps = () => calls.filter((c) => c.url().includes("/api/fno/live")).length;
  const before = snaps();
  for (let i = 0; i < 4; i++) {
    relay!.send(Buffer.from(makePacket({ mode: 3, exchange: 1, token: "99926000", ltp: 25911 + i })));
    await page.clock.runFor(2000);
  }
  expect(snaps()).toBe(before);

  // nobody touches the tab for 2+ min: ticks keep moving the page and nothing says "paused"
  for (let i = 0; i < 8; i++) {
    relay!.send(Buffer.from(makePacket({ mode: 3, exchange: 1, token: "99926000", ltp: 25920 + i })));
    await page.clock.runFor(20_000);
  }
  await expect(page.getByTestId("idle-banner")).toHaveCount(0);
  relay!.send(Buffer.from(makePacket({ mode: 3, exchange: 1, token: "99926000", ltp: 25950.25 })));
  await page.clock.runFor(600);
  await expect(strip).toContainText("25,950.25");
});

test("F&O: a position of another expiry (not in the chain) moves with its own ticks", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop positions panel");
  await page.clock.install({ time: MARKET_OPEN });
  await mockApi(page, { user: OWNER });
  const position = {
    token: "77777", symbol: "NIFTY29DEC2626000PE", opt: "PE", strike: "26000.00", expiry: "2026-12-29", lot_size: 65,
    product: "NRML", qty: 65, avg: "340.00", ltp: "341.00", realized_today: "0", charges_today: "0",
    stop: null, target: null, trail: null, opened_ts: 1765185600,
  };
  await page.route("**/api/fno/paper/sync", (r) =>
    r.fulfill({
      json: {
        day: "2026-12-09", is_today: true,
        wallet: { opening: "500000.00", cash: "477900.00", premium_held: "22100.00", margin_held: "0.00", blocked: "0.00", realized: "0.00", charges: "0.00", resets: 0 },
        today: { realized: "0", charges: "0", trades: 0, wins: 0, stops: 0 },
        positions: [position], orders: [], marks: [], market_open: true,
      },
    }),
  );
  await page.route("**/api/live/ticket", (r) =>
    r.fulfill({ json: { url: RELAY, ticket: "T", expires_at: "2026-12-09T05:01:00Z" } }),
  );
  let relay: WebSocketRoute | null = null;
  const wants: { params: { mode: number; tokenList: { exchangeType: number; tokens: string[] }[] } }[] = [];
  await page.routeWebSocket(RELAY, (ws) => {
    relay = ws;
    ws.onMessage((m) => (m === "ping" ? ws.send("pong") : wants.push(JSON.parse(String(m)))));
  });
  await page.goto("/fno");
  await expect(page.getByText("340.00 → 341.00")).toBeVisible();
  // LTP packets for the option outside the chain window
  await expect
    .poll(() => wants.some((w) => w.params.mode === 1 && w.params.tokenList.some((t) => t.exchangeType === 2 && t.tokens.includes("77777"))))
    .toBe(true);
  relay!.send(Buffer.from(makePacket({ mode: 1, exchange: 2, token: "77777", ltp: 357.75 })));
  await page.clock.runFor(600);
  await expect(page.getByText("340.00 → 357.75")).toBeVisible();
});

test("without a relay the page keeps polling as before", async ({ page }) => {
  await page.clock.install({ time: MARKET_OPEN });
  const calls = await mockApi(page, { user: OWNER }); // ticket route not mocked: 404
  await page.goto("/stock/RELIANCE");
  await expect(page.getByRole("heading", { name: "Reliance Industries Ltd." })).toBeVisible();
  const quoteCalls = () => calls.filter((c) => c.url().includes("/api/quotes?symbols=RELIANCE")).length;
  const before = quoteCalls();
  await page.clock.runFor(10_000);
  await expect.poll(quoteCalls).toBeGreaterThan(before);
});
