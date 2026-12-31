import { expect, type Page, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

const sw = (page: Page, name: string) => page.getByRole("switch", { name, exact: true });

async function noSideScroll(page: Page): Promise<void> {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
}

test("F&O strategies on desktop: the table, and a strategy's own page with every trade", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout; the phone has its own test below");
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  await expect(page.getByRole("heading", { name: "Strategies" })).toBeVisible();
  await expect(page.locator("body")).toContainText("Data up to 12 Dec 2026");
  const orb = page.getByTestId("card-orb");
  await expect(orb).toContainText("Passed");
  await expect(orb).toContainText("48%");
  await expect(orb.getByTestId("pnl-2025")).toHaveText("−₹12,000"); // each year on its own
  await expect(orb.getByTestId("pnl-2026")).toHaveText("+₹1,02,000");
  await expect(page.getByTestId("card-rejection")).toContainText("Not tested");

  await orb.click({ position: { x: 300, y: 20 } }); // anywhere on the row
  await expect(page).toHaveURL(/\/fno\/strategies\?s=orb$/);
  const one = page.getByTestId("strategy-page");
  await expect(one.getByRole("heading", { name: "Opening range breakout" })).toBeVisible();
  await expect(page.getByTestId("strategy-figures")).toContainText("Profit−₹12,000+₹1,02,000");
  await expect(page.getByTestId("strategy-figures")).toContainText("Won40%54%");
  await expect(page.getByTestId("strategy-figures")).toContainText("Biggest fall−₹38,000−₹21,000");
  const trades = page.getByTestId("strategy-trades");
  await expect(page.getByTestId("month-2026-01")).toContainText("26000CE"); // the newest month is open
  await expect(page.getByTestId("month-2026-01")).toContainText("₹15,665");
  await expect(page.getByTestId("month-2026-01")).toContainText("Target hit 10:30");
  await page.getByTestId("year-2025").click();
  await expect(page.getByTestId("year-sum")).toContainText("2025 · 1 trades · 0% won · −₹4,900");
  await expect(page.getByTestId("year-size")).toHaveText("₹5 lakh capital, 1% risk per trade");
  await expect(trades).toContainText("SL hit");
  await page.getByTestId("month-2025-06").getByRole("button").click();
  await expect(trades).not.toContainText("SL hit");

  await page.getByTestId("test-rules").getByRole("button").click();
  await expect(page.getByTestId("test-rules")).toContainText("Test average0.25Rneeds at least 0.15R");
  await page.getByTestId("by-day-type").getByRole("button").click();
  await expect(page.getByTestId("by-day-type")).toContainText("With the trend−₹12,00020 of 50 won+₹20,00028 of 40 won");
  await noSideScroll(page);
  await page.getByRole("link", { name: "‹ Strategies" }).click();
  await expect(orb).toBeVisible();
  expect(crashes).toEqual([]);
});

test("F&O strategies: ranked, filters, type and order", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  const cards = page.getByTestId("strategy-list").locator("[data-testid^=card-]");
  await expect(cards.first()).toHaveAttribute("data-testid", "card-orb"); // best average first
  await expect(cards.last()).toHaveAttribute("data-testid", "card-rejection"); // untested last
  await expect(page.getByTestId("card-sweep")).toContainText("Close miss");
  const tools = page.getByTestId("board-filters");
  await tools.getByRole("button", { name: "Close miss" }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.getByTestId("card-sweep")).toBeVisible();
  await tools.getByRole("button", { name: "Alert or buy on" }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.getByTestId("card-orb")).toBeVisible(); // Telegram is on
  // the choice stays after opening a strategy and going back
  await page.getByRole("link", { name: "Opening range breakout" }).click();
  await page.getByRole("link", { name: "‹ Strategies" }).click();
  await expect(cards).toHaveCount(1);
  await tools.getByRole("button", { name: "All", exact: true }).click();
  await tools.getByLabel("Type").selectOption("Reversal");
  await expect(cards).toHaveCount(2);
  await tools.getByLabel("Sort by").selectOption("Profit 2026");
  await expect(page.getByTestId("card-sweep")).toBeVisible();
});

test("F&O strategies: testing, Telegram and auto buy are three separate switches", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  const all = page.getByTestId("testing-all");
  await expect(all).toContainText("Testing: all 3 on");
  await sw(page, "Testing: Opening range breakout").click();
  await expect(page).toHaveURL(/\/fno\/strategies$/); // a switch does not open the strategy
  await expect(all).toContainText("Testing: 2 of 3 on");
  await all.click(); // one click: all on
  await expect(all).toContainText("Testing: all 3 on");
  await all.click();
  await expect(all).toContainText("Testing: 0 of 3 on");
  await expect(sw(page, "Auto buy: Opening range breakout")).toHaveAttribute("aria-checked", "false");
  await expect(sw(page, "Telegram alert: Opening range breakout")).toHaveAttribute("aria-checked", "true");

  await page.getByRole("link", { name: "Liquidity sweep (fake breakout)" }).click();
  const buy = sw(page, "Auto buy");
  await expect(buy).toContainText("Turn on to buy 2 lots from your wallet");
  await buy.click();
  await expect(buy).toHaveAttribute("aria-checked", "true");
  await expect(buy).toContainText("Buys 2 lots from your wallet on every signal");
  await expect(sw(page, "Telegram alert")).toHaveAttribute("aria-checked", "false");
  await expect(sw(page, "Testing")).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("strategy-page")).toContainText("has not passed its test and lost money in 2025");
  await page.goto("/fno/calls"); // the same switch as in Call settings
  await page.getByRole("button", { name: "Call settings" }).click();
  await expect(page.getByRole("switch", { name: "Auto paper trade: Liquidity sweep (fake breakout)" })).toHaveAttribute("aria-checked", "true");
});

test("F&O strategies: the friend sees the Telegram switch but cannot change it", async ({ page }) => {
  await mockApi(page, { user: { client_code: "FRIEND2", name: "Friend" } });
  await page.goto("/fno/strategies");
  await expect(sw(page, "Telegram alert: Opening range breakout")).toBeDisabled();
  await expect(sw(page, "Auto buy: Opening range breakout")).toBeEnabled();
  await page.goto("/fno/strategies?s=orb");
  await expect(sw(page, "Telegram alert")).toBeDisabled();
  await expect(sw(page, "Telegram alert")).toContainText("On, set by the owner");
});

test("F&O strategies: a refused switch goes back and says why", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.route("**/api/fno/calls/auto", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "x", message: "Try again." } }) }));
  await page.goto("/fno/strategies");
  const buy = sw(page, "Auto buy: Opening range breakout");
  await buy.click();
  await expect(page.getByRole("alert").filter({ hasText: "Try again." })).toBeVisible();
  await expect(buy).toHaveAttribute("aria-checked", "false");
});

test("F&O strategies on the phone: cards; a tap opens the strategy, Back returns to the same place", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  const orb = page.getByTestId("card-orb");
  await expect(orb.getByTestId("pnl-2025")).toHaveText("2025−₹12,000");
  await expect(orb.getByTestId("pnl-2026")).toHaveText("2026+₹1,02,000");
  await expect(orb).toContainText("48% won, 120 trades");
  await noSideScroll(page);
  await page.getByTestId("card-rejection").scrollIntoViewIfNeeded();
  const top = () => page.getByTestId("strategy-list").evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const before = await top();
  await page.getByRole("link", { name: "Rejection wick at a level" }).click();
  await expect(page.getByTestId("strategy-page")).toContainText("Not tested yet.");
  await page.getByRole("link", { name: "‹ Strategies" }).click();
  await expect(page.getByTestId("card-rejection")).toBeInViewport();
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(2);

  await page.getByRole("link", { name: "Opening range breakout" }).click();
  await expect(page.getByTestId("month-2026-01")).toContainText("₹15,665 used");
  await page.getByTestId("year-2025").click();
  await expect(page.getByTestId("month-2025-06")).toContainText("SL hit");
  await noSideScroll(page);
});

test("F&O strategies on desktop: the page fits the screen, the parts scroll on their own", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  await mockApi(page, { user: OWNER });
  const inside = (ids: string[]) =>
    page.evaluate((all) => [document.documentElement.scrollHeight, ...all.map((id) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().bottom)].every((v) => v <= window.innerHeight + 1), ids);
  await page.goto("/fno/strategies");
  await expect(page.getByTestId("card-orb")).toBeVisible();
  expect(await inside(["strategy-box"])).toBe(true);
  await page.goto("/fno/strategies?s=sweep");
  await expect(page.getByTestId("month-2026-01")).toBeVisible();
  expect(await inside(["strategy-about", "strategy-trades"])).toBe(true);
});

test("F&O simulator Replay: a call shows only once the clock reaches it", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop bar");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/sim");
  const picker = page.getByTestId("sim-picker");
  await page.getByLabel("Day", { exact: true }).fill("2026-01-05");
  await picker.getByRole("button", { name: "Start at 09:15" }).click();
  const calls = page.getByTestId("sim-calls");
  await expect(calls).toHaveText(/Calls 0/);
  await calls.click();
  await expect(page.getByText("No call yet at this time.")).toBeVisible();
  await page.getByLabel("Jump to time").fill("10:00");
  await page.getByRole("button", { name: "Jump" }).click();
  await expect(calls).toHaveText(/Calls 1/);
  await expect(page.getByText("BUY 26000 CE")).toBeVisible();
  await expect(page.getByText("Open", { exact: true })).toBeVisible();
  await page.getByLabel("Jump to time").fill("10:45");
  await page.getByRole("button", { name: "Jump" }).click();
  await expect(page.getByText(/Target hit 10:30/)).toBeVisible();
  await expect(page.getByTestId("sim-calls-total")).toContainText("1 closed");
});

test("F&O strategies: nothing is cut on any PC screen", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop table");
  await mockApi(page, { user: OWNER });
  for (const width of [800, 1100, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/fno/strategies");
    const box = page.getByTestId("strategy-box");
    await expect(page.getByTestId("card-orb")).toBeVisible();
    const [scroll, client] = await box.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(scroll, `table width at ${width}px`).toBeLessThanOrEqual(client);
    const name = await page.getByRole("link", { name: "Opening range breakout" }).boundingBox();
    expect(name?.width ?? 0, `name column at ${width}px`).toBeGreaterThan(110);
    await page.goto("/fno/strategies?s=orb");
    await expect(page.getByTestId("month-2026-01")).toBeVisible();
    for (const id of ["strategy-about", "strategy-trades"]) {
      const [s, c] = await page.getByTestId(id).evaluate((e) => [e.scrollWidth, e.clientWidth]);
      expect(s, `${id} at ${width}px`).toBeLessThanOrEqual(c);
    }
  }
});
