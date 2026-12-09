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
  // Angel's own subscribe request: RELIANCE's token on NSE (exchange 1), quote packets (mode 2)
  expect(wants).toContainEqual({ correlationID: "tl", action: 1, params: { mode: 2, tokenList: [{ exchangeType: 1, tokens: ["1000"] }] } });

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

test("home heatmap and top movers move with ticks", async ({ page, isMobile }) => {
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

  // TCS (token 1001, previous close 1000) jumps 10%: it becomes a gainer and its tile turns green
  relay!.send(Buffer.from(makePacket({ mode: 1, exchange: 1, token: "1001", ltp: 1100 })));
  await page.clock.runFor(500);
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toBeVisible();
  if (!isMobile) await expect(page.getByText("+10.00%").first()).toBeVisible();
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
