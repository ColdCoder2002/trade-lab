import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

import { makePacket } from "../lib/relay/packet-fixture";
import { mockApi, OWNER } from "./mock-api";

const RELAY = "ws://relay.test/ws";

async function fits(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
}

test("F&O paper: ₹10 lakh wallet, daily P&L heatmap, capital rules", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/paper");
  const funds = page.getByTestId("fno-funds");
  await expect(funds).toContainText("₹10,00,000");
  await expect(funds).not.toContainText("Locked");
  const heat = page.getByTestId("fno-heatmap");
  await expect(heat.getByRole("link", { name: /2026-12-08: \+₹7,260/ })).toHaveClass(/bg-f-up(?!\/)/);
  await expect(heat.getByRole("link", { name: /2026-12-14: -₹4,870/ })).toHaveClass(/bg-f-dn/);
  await expect(heat.getByRole("link", { name: /2026-12-07: \+₹980/ })).toHaveClass(/bg-f-up\/25/);
  await expect(page.getByText("Risk per trade")).toBeVisible();
  await expect(page.getByTestId("fno-blocked")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("New trades allowed");
  await expect(page.locator("body")).not.toContainText("Reset");
  await fits(page);
  await heat.getByRole("link", { name: /2026-12-14/ }).click();
  await expect(page).toHaveURL(/\/fno\/journal\?day=2026-12-14/);
  expect(crashes).toEqual([]);
});

test("F&O paper: after 3 stop-losses new trades stop; the user can keep trading, and switch it off again", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER, fnoStops: 3 });
  await page.goto("/fno/paper");
  const stop = page.getByTestId("fno-blocked");
  const toggle = page.getByRole("switch", { name: "Keep trading after 3 stop-losses" });
  await expect(stop).toHaveText("3 stop-losses in a row today. No new trades today.");
  await expect(toggle).not.toBeChecked();
  if (isMobile) {
    const [rules, heat] = [await stop.boundingBox(), await page.getByTestId("fno-heatmap").boundingBox()];
    expect(rules!.y).toBeLessThan(heat!.y); // the box moves up while it stops trades
  }
  await fits(page);
  await page.getByRole("button", { name: "Keep trading", exact: true }).click();
  await expect(toggle).toBeChecked();
  await expect(stop).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Keep trading", exact: true })).toHaveCount(0);
  await toggle.click();
  await expect(stop).toBeVisible();
});

test("F&O paper: heatmap range and open positions with their capital", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  const pos = {
    token: "2001", symbol: "NIFTY22DEC2625850CE", opt: "CE", strike: "25850.00", expiry: "2026-12-22", lot_size: 65,
    product: "MIS", qty: 195, avg: "120.45", ltp: "110.45", realized_today: "0", charges_today: "0",
    stop: "95.00", target: "145.00", trail: null, opened_ts: 1765785600,
  };
  await page.route("**/api/fno/paper/sync", (r) =>
    r.fulfill({
      json: {
        day: "2026-12-15", is_today: true,
        wallet: { opening: "1000000.00", locked: "0.00", cash: "976512.25", premium_held: "23487.75", margin_held: "0.00", blocked: "0.00", realized: "0.00", charges: "20.00", resets: 0 },
        today: { realized: "0", charges: "20", trades: 0, wins: 0, stops: 0 },
        positions: [pos], orders: [], marks: [], market_open: true, server_ts: 1765785600,
      },
    }),
  );
  await page.goto("/fno/paper");
  const open = page.getByTestId("fno-open-now");
  await expect(open).toContainText("NIFTY 25,850 CE");
  await expect(open).toContainText("-₹1,950");
  await expect(open).toContainText("₹23,488");
  await expect(open).toContainText("2.3%");
  const heat = page.getByTestId("fno-heatmap");
  const range = page.getByLabel("Heatmap range");
  await range.selectOption("1m");
  await expect(heat.getByRole("link", { name: /2026-12-08/ })).toBeVisible();
  await range.selectOption("custom");
  await page.getByLabel("From date").fill("2026-12-10");
  await page.getByLabel("To date").fill("2026-12-11");
  await expect(heat.getByRole("link", { name: /2026-12-08/ })).toHaveCount(0);
  await expect(heat.getByRole("link", { name: /2026-12-11/ })).toBeVisible();
  if (isMobile) await fits(page);
});

test("F&O journal: write why a trade was taken", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/journal");
  await expect(page.getByRole("heading", { name: "Journal" })).toBeVisible();
  // Journal is a tab of Paper: the menu has no Journal or Data, Paper stays marked
  await expect(page.getByTestId("paper-tabs").getByRole("link", { name: "Paper" })).toBeVisible();
  const menu = page.locator('nav[aria-label="F&O"]:visible, nav[aria-label="F&O sections"]:visible');
  await expect(menu.getByRole("link", { name: "Journal" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Data" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Paper" })).toBeVisible();
  await expect(page.getByTestId("trip-899")).toHaveCount(0);
  const day = page.getByTestId("day-2026-12-14");
  await expect(day).toHaveAttribute("aria-expanded", "false");
  await day.click();
  const row = page.getByTestId("trip-899");
  await expect(row).toContainText("NIFTY 22 DEC 26150 PE");
  await row.click();
  const why = page.getByLabel("Why I took it");
  await expect(why).toHaveValue("Gap down, thought it would break PDL.");
  await why.fill("Gap down below PDL, volume high");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  if (!isMobile) await expect(row).toContainText("Gap down below PDL");
  await fits(page);
});

test("F&O calls: money used, one-tap paper trade, then the user's own trade", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  const open = page.getByTestId("call-12");
  await expect(open).toContainText("NIFTY 26150");
  await expect(open).toContainText("₹12,038"); // 92.60 x 2 lots x 65
  await expect(open).toContainText("−₹2,106"); // at the stop, 2 lots
  await expect(open).toContainText("+₹4,446"); // at the target
  await expect(open.getByTestId("call-left")).toHaveText(/^\d+:\d\d$/);
  await open.getByRole("button", { name: "3 lots · 1% risk" }).click();
  await expect(open).toContainText("₹18,057");
  await open.getByRole("button", { name: "2 lots", exact: true }).click();
  await open.getByRole("button", { name: /^Paper trade/ }).click();
  // Testing keeps its own numbers; the trade itself is one tap away
  await expect(open).toContainText("In wallet");
  await expect(open).not.toContainText("You bought at");
  await open.getByRole("button", { name: "See in My wallet" }).click();
  await expect(open).toContainText("You bought at");
  await expect(open).toContainText("₹93.00");
  await expect(open.getByText("By you")).toBeVisible();
  await expect(open.getByRole("link", { name: "Open on Live" })).toBeVisible();
  await page.getByTestId("calls-sections").getByRole("button", { name: /^Testing/ }).click();
  // a closed one opens to its details
  const done = page.getByTestId("call-11");
  await expect(done).toContainText("+₹4,511");
  await expect(done).toContainText("₹15,392");
  await done.getByRole("button").click();
  await expect(done.getByTestId("call-detail")).toContainText("Opening range breakout");
  if (isMobile) await expect(page.getByLabel("History range")).toHaveCount(0); // its own tab
  await fits(page);
});

test("F&O calls: watch signals show their strategies; the day's win rate and money", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  const w = page.getByTestId("watch-41");
  await expect(w).toContainText("VWAP reclaim");
  await expect(w).toContainText("+1");
  // an auto buy that did not go through says why; it can still be bought by hand
  await expect(w.getByTestId("auto-note")).toHaveText("Not bought automatically: Log in to Angel for the day.");
  await w.getByRole("button", { name: "Strategies" }).click();
  await expect(w.getByText("Back above VWAP after a dip below")).toBeVisible();
  await w.getByRole("button", { name: "4 lots · 1% risk" }).click();
  await w.getByRole("button", { name: /^Paper trade/ }).click();
  await expect(w).toContainText("In wallet");
  await expect(w.getByTestId("auto-note")).toHaveCount(0);
  // the signal that made a call shows on the call; the one against the trend is hidden
  await expect(page.getByTestId("watch-40")).toHaveCount(0);
  await expect(page.getByTestId("watch-39")).toHaveCount(0);
  const auto = page.getByTestId("watch-38");
  await expect(auto).toContainText("Target hit 11:42");
  await expect(auto.getByText("In wallet", { exact: true }).locator("visible=true")).toBeVisible();
  const sum = page.getByTestId("calls-sum").first();
  await expect(sum).toContainText("+₹8,151"); // 4,511 + 3,640
  await expect(sum).toContainText("100% win rate");
  await expect(sum).toContainText("Avg money per trade");
  await page.getByTestId("calls-filter").getByRole("button", { name: /^Calls/ }).click();
  await expect(w).toHaveCount(0);
  await expect(sum).toContainText("+₹4,511");
  await fits(page);
});

test("F&O calls: My wallet shows only what was bought, after charges; History follows", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  const tabs = page.getByTestId("calls-sections");
  await expect(tabs.getByRole("button", { name: /^Testing/ })).toHaveText("Testing All 3 strategies");
  await expect(page.getByTestId("watch-38")).toContainText("+₹3,640"); // 2 lots, before charges
  await tabs.getByRole("button", { name: "My wallet 1" }).click();
  const wallet = page.getByTestId("calls-wallet");
  await expect(wallet.locator("article")).toHaveCount(1);
  const mine = wallet.getByTestId("watch-38");
  await expect(mine).toContainText("+₹3,440");
  await expect(mine).toContainText("Target hit 11:44");
  await expect(mine.getByText("Auto", { exact: true }).locator("visible=true")).toBeVisible();
  await expect(wallet.getByTestId("calls-sum")).toContainText("Wallet now");
  await expect(wallet.getByTestId("calls-sum")).toContainText("after charges");
  await expect(page.getByTestId("calls-filter")).toHaveCount(0);
  await mine.getByRole("button").click();
  await expect(mine.getByTestId("call-detail")).toContainText("Charges₹70");
  await fits(page);
  if (isMobile) await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByTestId("history-2026-12-14")).toHaveCount(0); // nothing bought that day
  const day = page.getByTestId("history-2026-12-11");
  await expect(day).toContainText("+₹4,340");
  await day.getByRole("button").first().click();
  await expect(day.getByTestId("call-8")).toContainText("Sold by you");
  await tabs.getByRole("button", { name: /^Testing/ }).click();
  await expect(page.getByTestId("history-2026-12-14")).toBeVisible();
});

test("F&O: a live tick at the target shows the hit at once, on any F&O page", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T13:08:00+05:30") });
  await mockApi(page, { user: OWNER });
  await page.route("**/api/live/ticket", (r) => r.fulfill({ json: { url: RELAY, ticket: "T", expires_at: "2026-12-15T08:00:00Z" } }));
  let relay: WebSocketRoute | null = null;
  let subscribed = "";
  await page.routeWebSocket(RELAY, (ws) => {
    relay = ws;
    ws.onMessage((m) => (m === "ping" ? ws.send("pong") : void (subscribed += String(m))));
  });
  const tick = (exchange: number, token: string, ltp: number) => relay!.send(Buffer.from(makePacket({ mode: 1, exchange, token, ltp })));
  await page.goto("/fno/calls");
  const w = page.getByTestId("watch-41");
  await expect.poll(async () => (await page.clock.runFor(500), subscribed.includes("4101") && subscribed.includes("99926000"))).toBe(true);
  tick(2, "4101", 70);
  await page.clock.runFor(1500);
  await expect(w.getByTestId("call-profit")).toHaveText("+₹1,612"); // (70 - 57.60) x 130
  tick(1, "99926000", 26291);
  await page.clock.runFor(200);
  await expect(page.getByTestId("call-hit")).toHaveCount(0);
  tick(1, "99926000", 26292);
  await expect(page.getByTestId("call-hit")).toContainText("Target hit");
  await expect(page.getByTestId("call-hit")).toContainText("NIFTY 26250 CE");
  await expect(w).toContainText("Target hit 13:08");
  await page.clock.runFor(8000);
  await expect(page.getByTestId("call-hit")).toHaveCount(0);
  await expect(w).toContainText("Target hit"); // stays, though the server still says open
});

test("F&O: the bell counts today's calls; a call is only bought when tapped", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno");
  // the desktop bar is in the page on phones too (hidden): use the visible bell
  const bell = page.locator('[data-testid="call-bell"]:visible');
  await expect(bell.getByTestId("call-bell-count")).toHaveText("2");
  await bell.click();
  const open = page.getByTestId("bell-call-12");
  await expect(open).toContainText("NIFTY 22 DEC 26150 PE");
  await expect(open).toContainText("SL ₹76.40");
  await expect(page.getByTestId("bell-call-11")).toContainText("Taken ✓");
  await open.getByRole("button", { name: "Paper trade · 2 lots" }).click();
  await expect(open).toContainText("Taken ✓");
  if (isMobile) await fits(page);
});

test("F&O calls: settings and history", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  await page.getByRole("button", { name: "Call settings" }).click();
  const box = page.getByRole("dialog", { name: "Call settings" });
  const auto = box.getByRole("switch", { name: "Auto paper trade: Opening range breakout" });
  await expect(auto).toHaveAttribute("aria-checked", "false");
  await auto.click();
  await expect(auto).toHaveAttribute("aria-checked", "true");
  const pause = box.getByRole("switch", { name: "Pause today" });
  await pause.click();
  await expect(pause).toHaveAttribute("aria-checked", "true");
  await box.getByRole("button", { name: "Show all 3" }).click();
  await expect(box.getByRole("switch", { name: "Auto paper trade: Rejection wick at a level" })).toBeVisible();
  await page.mouse.click(20, 60);
  await expect(auto).toHaveCount(0);

  // history: each day opens to its calls with their money and P&L at 2 lots
  if (isMobile) await page.getByRole("button", { name: "History" }).click();
  const day = page.getByTestId("history-2026-12-14");
  await expect(day).toContainText("+₹1,109"); // the call −1,491 + the signal +2,600
  await day.getByRole("button").first().click();
  await expect(day.getByTestId("watch-70")).toContainText("+₹2,600");
  await expect(day.getByTestId("watch-70")).toContainText("₹10,400 used");
  await page.getByTestId("history-filter").getByRole("button", { name: "Calls" }).click();
  await expect(day.getByTestId("watch-70")).toHaveCount(0);
  await page.getByLabel("History range").selectOption("custom");
  await expect(page.getByLabel("From date")).toBeVisible();
  await fits(page);
});
