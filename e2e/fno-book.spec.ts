import { expect, test, type Page } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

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
  await expect(page.locator("body")).not.toContainText("Reset");
  await fits(page);
  await heat.getByRole("link", { name: /2026-12-14/ }).click();
  await expect(page).toHaveURL(/\/fno\/journal\?day=2026-12-14/);
  expect(crashes).toEqual([]);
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

test("F&O calls: today's calls, one-tap paper trade, pause", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  await expect(page.getByTestId("calls-on")).toContainText("Opening range breakout");
  const open = page.getByTestId("call-12");
  await expect(open).toContainText("NIFTY 22 DEC 26150 PE");
  await expect(open).toContainText("₹76.40");
  await expect(open.getByRole("button", { name: "3 lots (1% risk)" })).toBeVisible();
  await open.getByRole("button", { name: "Paper trade · 2 lots" }).click();
  await expect(open.getByRole("link", { name: "Taken ✓" })).toBeVisible();
  await expect(page.getByTestId("call-11")).toContainText("+2.02R");
  // every card shows its result at 2 lots, taken or not
  await expect(page.getByTestId("call-11").getByTestId("card-result")).toContainText("+₹4,511");
  const pause = page.getByRole("switch", { name: "Pause today" });
  await pause.click();
  await expect(pause).toHaveAttribute("aria-checked", "true");
  await fits(page);
});

test("F&O calls: watch signals show dots, names open on tap, one-tap paper trade", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  const w = page.getByTestId("watch-41");
  await expect(w).toContainText("26250");
  await expect(w).toContainText("2 strategies agree");
  await expect(w.getByText("VWAP reclaim")).toBeHidden();
  await w.getByRole("button", { expanded: false }).click();
  await expect(w.getByText("VWAP reclaim")).toBeVisible();
  await w.getByRole("button", { name: "4 lots (1% risk)" }).click();
  await expect(w.getByRole("link", { name: /Taken ✓/ })).toBeVisible();
  // the signal that made a call shows on the call; the one against the trend is hidden
  await expect(page.getByTestId("call-12")).toContainText("2 strategies agree");
  await expect(page.getByTestId("watch-40")).toHaveCount(0);
  await expect(page.getByTestId("watch-39")).toHaveCount(0);
  // a signal is followed after it expires: target hit, result at 2 lots
  const done = page.getByTestId("watch-38");
  await expect(done).toContainText("Target hit");
  await expect(done.getByTestId("card-result")).toContainText("+₹3,640");
  // the strike is never cut (phone: on its own line)
  for (const t of await page.getByTestId("card-title").all()) {
    expect(await t.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await expect(t).toContainText(/\d{5} (CE|PE)$/);
  }
  await page.getByTestId("calls-filter").getByRole("button", { name: /^Calls/ }).click();
  await expect(w).toHaveCount(0);
  await fits(page);
});

test("F&O strategies: the owner switches live alerts; a failing one says Not passed", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop detail pane");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  await page.getByTestId("card-sweep").getByRole("button").click();
  const sw = page.getByTestId("alerts-sweep").getByRole("switch", { name: "Live alerts" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("alerts-sweep")).toContainText("Not passed");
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

test("F&O calls: auto paper trade switch per strategy, and what a call would have made", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/calls");
  const auto = page.getByRole("switch", { name: "Auto paper trade: Opening range breakout" });
  await expect(auto).toHaveAttribute("aria-checked", "false");
  await auto.click();
  await expect(auto).toHaveAttribute("aria-checked", "true");
  // history: each day opens to its calls with their P&L at 2 lots
  const day = page.getByTestId("history-2026-12-14");
  await expect(day).toContainText("+₹1,109"); // the call -1,491 + the watch signal +2,600
  await expect(page.getByText("-₹1,491")).toHaveCount(0);
  await day.getByRole("button").click();
  await expect(day.getByText("-₹1,491")).toBeVisible();
  await expect(day).toContainText("VWAP reclaim +1");
  await page.getByTestId("history-filter").getByRole("button", { name: "Calls" }).click();
  await expect(day).toContainText("-₹1,491");
  // today's total at 2 lots (the open call is still running)
  await expect(page.getByTestId("calls-sum").first()).toContainText("Today at 2 lots");
  await expect(page.getByTestId("calls-sum").first()).toContainText("2 running");
  await page.getByLabel("History range").selectOption("custom");
  await expect(page.getByLabel("From date")).toBeVisible();
  await fits(page);
});
