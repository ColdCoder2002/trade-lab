import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

import { makePacket } from "../lib/relay/packet-fixture";
import { mockApi, OWNER } from "./mock-api";

const RELAY = "ws://relay.test/ws";
const TODAY = "2026-12-15";
const at = (h: number, m: number) => Date.parse(`${TODAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`) / 1000;

const rule = { stop_pct: "30", arm_pct: "50", give_pct: "30" };
const signal = (over: Record<string, unknown> = {}) => ({
  id: 50,
  at_ts: at(9, 15),
  side: "SD",
  skipped: false,
  call_id: null,
  strategies: [{ key: "expiry_straddle", name: "Expiry straddle", tier: "few", reason: "Expiry day: a call and a put, both at the same strike" }],
  valid_till: at(9, 30),
  spot: "26211.00",
  stop_level: "26211.00",
  target_level: "26211.00",
  label: "NIFTY 15 DEC 26200 CE + 26200 PE",
  entry: "134.70",
  max_entry: "141.45",
  stop: "94.30",
  target: null,
  mine: { lots: 0, skip: "", order_id: null },
  token: "5001",
  lot_size: 65,
  status: "OPEN",
  pair: { token2: "5002", peak: "134.70", order2_id: null, ...rule },
  ...over,
});
const strangle = signal({
  id: 51,
  side: "SG",
  strategies: [{ key: "expiry_strangle", name: "Expiry strangle", tier: "few", reason: "Expiry day: a call and a put, each 100 points away" }],
  label: "NIFTY 15 DEC 26300 CE + 26100 PE",
  entry: "62.00",
  max_entry: "65.10",
  stop: "43.40",
  token: "5003",
  status: "TARGET",
  exit_ts: at(10, 42),
  exit_price: "104.50",
  r: "2.28",
  small: "5525.00",
  pair: { token2: "5004", peak: "122.00", order2_id: 962, ...rule },
  mine: {
    lots: 0,
    skip: "",
    order_id: 961,
    auto: true,
    trade: { ts: at(9, 20), price: "62.20", qty: 130, auto: true, exit: "104.10", exit_ts: at(10, 42), closed_by: "TARGET", charges: "148.00", net: "5299.00" },
  },
});

async function open(page: Page, path: string, watch = [signal(), strangle]) {
  await mockApi(page, { user: OWNER });
  await page.route("**/api/fno/calls", (r) =>
    r.fulfill({
      json: { calls: [], watch, score: { calls: 0, wins: 0, avg_r: null, total_r: "0" }, switches: [], paused: false, shadow: true, owner: true, today: TODAY, server_ts: at(9, 21), auto: [], small_lots: 2, testing: 0 },
    }),
  );
  await page.goto(path);
}

async function fits(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
}

test("F&O calls: a running straddle is one card; its stop loss follows the best price", async ({ page }) => {
  await page.clock.install({ time: new Date(`${TODAY}T09:21:00+05:30`) });
  let relay: WebSocketRoute | null = null;
  let subscribed = "";
  await page.routeWebSocket(RELAY, (ws) => {
    relay = ws;
    ws.onMessage((m) => (m === "ping" ? ws.send("pong") : void (subscribed += String(m))));
  });
  await open(page, "/fno/calls");
  await page.route("**/api/live/ticket", (r) => r.fulfill({ json: { url: RELAY, ticket: "T", expires_at: "2026-12-15T08:00:00Z" } }));
  await page.reload();
  const tick = (token: string, ltp: number) => relay!.send(Buffer.from(makePacket({ mode: 1, exchange: 2, token, ltp })));
  const card = page.getByTestId("watch-50");
  await expect(card).toContainText("NIFTY 26200");
  await expect(card).toContainText("₹17,511"); // 134.70 x 130: both options
  const track = card.getByTestId("call-track");
  await expect(track).toContainText("Stop loss₹94.29−₹5,253");
  await expect(track).toContainText("Stop starts to follow₹202.05+₹8,756");
  await expect.poll(async () => (await page.clock.runFor(500), subscribed.includes("5001") && subscribed.includes("5002"))).toBe(true);
  tick("5001", 180);
  await page.clock.runFor(1500);
  await expect(card.getByTestId("call-profit")).toHaveText("—"); // one of the two prices is missing
  tick("5002", 40);
  await page.clock.runFor(1500);
  await expect(card.getByTestId("call-profit")).toHaveText("+₹11,089"); // (220 - 134.70) x 130
  await expect(track).toContainText("Best so far₹220.00");
  tick("5002", 30);
  await page.clock.runFor(1500);
  await expect(track).toContainText("Stop loss₹194.41+₹7,762"); // 220 - 30% of 85.30
  await expect(track).toContainText("Best so far₹220.00");
  await card.getByRole("button", { name: "Strategies" }).click();
  await expect(card).toContainText("Both are sold together");
  await fits(page);
});

test("F&O calls: a finished strangle, and the wallet's own trade of it", async ({ page }) => {
  await page.clock.install({ time: new Date(`${TODAY}T11:00:00+05:30`) });
  await open(page, "/fno/calls");
  const row = page.getByTestId("watch-51");
  await expect(row).toContainText("NIFTY 26300/26100");
  await expect(row).toContainText("+₹5,525");
  await expect(row).toContainText("Profit 10:42");
  await row.getByRole("button").click();
  await expect(row.getByTestId("call-detail")).toContainText("Best price₹122.00 +₹7,800");
  await fits(page);
  await page.getByTestId("calls-sections").getByRole("button", { name: "My wallet 1" }).click();
  const mine = page.getByTestId("calls-wallet").getByTestId("watch-51");
  await expect(mine).toContainText("+₹5,299");
  await expect(mine).toContainText("Profit 10:42");
});

test("F&O strategies: the straddle's page says its results are from real prices only", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  const year = { trades: 3, wins: 2, pnl: "14300.00", avg_win: "8700.00", avg_loss: "-3100.00", avg_used: "15660.00", worst_fall: "3100.00", by_trend: {} };
  const sum = { trades: 3, wins: 2, win_rate: "66.67", avg_r: "1.05", profit_factor: "5.6", pnl: "14300.00", charges: "420.00", max_dd_r: "0.66" };
  const none = { ...sum, trades: 0, wins: 0, pnl: "0" };
  const card = {
    key: "expiry_strangle", name: "Expiry strangle", idea: "Expiry day 09:20: buys a call and a put 100 points away, sells both together", status: "ok", alerts: false, testing: true, auto: false,
    ran_at: "2026-12-31T20:00:00Z", days: 20, first_day: "2026-12-03", last_day: "2026-12-31", passed: false, reasons: [], train: none, test: sum, skipped: {}, tier: "few", group: "Straddle", pair: true,
    checks: [{ label: "Test trades", ok: false, value: "3", need: ">= 40" }], years: { 2026: year },
  };
  const trade = {
    day: TODAY, side: "CE", strike: 26300, strike2: 26100, reason: "", stop: "104.00", target: "0", entry_ts: at(9, 20), entry: "62.10", exit_ts: at(10, 42), exit: "103.90", exit_kind: "TARGET",
    lots: 2, qty: 130, risk: "2422.00", charges: "140.00", pnl: "5294.00", r: "2.19", expiry_day: true, source: "recorded",
  };
  await page.route("**/api/fno/strategies", (r) => r.fulfill({ json: { items: [card], owner: true } }));
  await page.route("**/api/fno/strategies/expiry_strangle/trades", (r) => r.fulfill({ json: { key: "expiry_strangle", trades: [trade] } }));
  await page.goto("/fno/strategies");
  await page.getByLabel("Type").selectOption("Straddle");
  await page.getByRole("link", { name: "Expiry strangle" }).click();
  await expect(page.getByTestId("year-size")).toHaveText("2 lots per trade");
  const month = page.getByTestId("month-2026-12");
  await expect(month).toContainText("26300/26100");
  await expect(month).toContainText("Profit 10:42");
  await expect(page.locator("body")).toContainText("Expiry days with real option prices only, from 3 Dec 2026. 2 lots per trade.");
  await expect(page.getByTestId("by-day-type")).toHaveCount(0);
  await fits(page);
});
