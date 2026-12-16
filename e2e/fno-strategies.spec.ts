import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O strategies on desktop: list on the left, the picked strategy in full on the right", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "desktop layout; the phone has its own test below");
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  await expect(page.getByRole("heading", { name: "Strategies" })).toBeVisible();
  const summary = page.getByTestId("strategies-summary");
  await expect(summary).toContainText("3 strategies");
  await expect(summary).toContainText("test since 2025");
  await expect(page.getByTestId("card-orb")).toContainText("+0.25R");
  await expect(page.getByTestId("card-rejection")).toContainText("Not tested yet");
  await expect(page.locator("body")).not.toContainText("PASS");

  const detail = page.getByTestId("strategy-detail");
  await expect(detail).toContainText("Opening range breakout"); // the first one is open
  await expect(detail.getByTestId("r-curve")).toBeVisible();
  await expect(detail.getByTestId("pass-checks")).toContainText("+₹1,50,000");
  await expect(detail).toContainText("26000 CE"); // trades shown right away
  await detail.getByTestId("year-2025").click();
  await expect(detail).toContainText("-1.02R");
  const dayType = detail.getByTestId("by-day-type");
  await expect(dayType).toContainText("With the trend");
  await expect(dayType).toContainText("✓ Passes");
  await expect(dayType).toContainText("No trades"); // before 09:30 has none

  await page.getByTestId("card-sweep").getByRole("button").click();
  await expect(detail).toContainText("Liquidity sweep");
  await expect(detail.getByTestId("pass-checks")).toContainText("✕Test average0.05R");
  await expect(detail).toContainText("3 × one lot risked more than 1.5%");
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
  expect(crashes).toEqual([]);
});

test("F&O strategies leaderboard: ranked, tier chips, filters and Rank by", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  const list = page.getByTestId("strategy-list");
  await expect(page.getByTestId("card-orb")).toContainText("Passed");
  await expect(page.getByTestId("card-sweep")).toContainText("Close miss");
  await expect(page.getByTestId("card-rejection")).toContainText("Not tested");
  // best test average first; untested last, unranked
  await expect(list.locator("[data-testid^=card-]").first()).toHaveAttribute("data-testid", "card-orb");
  await expect(list.locator("[data-testid^=card-]").last()).toHaveAttribute("data-testid", "card-rejection");
  const filters = page.getByTestId("board-filters");
  await filters.getByRole("button", { name: /^Close misses/ }).click();
  await expect(page.getByTestId("card-orb")).toHaveCount(0);
  await expect(page.getByTestId("card-sweep")).toBeVisible();
  await filters.getByRole("button", { name: /^All/ }).click();
  await filters.getByLabel("Rank by").selectOption("trades");
  await expect(page.getByTestId("card-orb")).toBeVisible();
});

test("F&O strategies on the phone: a tap opens the strategy's own page, Back returns", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  const orb = page.getByTestId("card-orb");
  await expect(orb).toContainText("+0.25R");
  await expect(page.getByTestId("card-sweep")).toContainText("Watch only · no alerts");
  await orb.getByRole("link").click();
  await expect(page).toHaveURL(/\/fno\/strategies\?s=orb$/);
  const detail = page.getByTestId("strategy-page");
  await expect(detail).toContainText("Opening range breakout");
  await expect(detail.getByTestId("r-curve")).toBeVisible();
  await expect(detail.getByTestId("pass-checks")).toContainText("+₹1,50,000");
  await expect(detail.getByTestId("by-day-type")).toContainText("Against the trend");
  await expect(detail).toContainText("26000 CE");
  await detail.getByTestId("year-2025").click();
  await expect(detail).toContainText("-1.02R");
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
  await page.getByRole("link", { name: "‹ Strategies" }).click();
  await expect(page).toHaveURL(/\/fno\/strategies$/);
  await expect(page.getByTestId("card-sweep")).toBeVisible();
});

test("F&O strategy link on desktop opens the list with that strategy picked", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies?s=sweep");
  await expect(page.getByTestId("strategy-detail")).toContainText("Liquidity sweep");
});

test("F&O strategies on desktop: the page fits the screen, list and detail scroll on their own", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "desktop layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  await expect(page.getByTestId("strategy-detail")).toBeVisible();
  const fit = await page.evaluate(() => {
    const vh = window.innerHeight;
    const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().bottom;
    return {
      page: document.documentElement.scrollHeight <= vh + 1,
      list: box("strategy-list") <= vh,
      detail: box("strategy-detail") <= vh,
    };
  });
  expect(fit).toEqual({ page: true, list: true, detail: true });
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

test("F&O strategies leaderboard: the table never cuts, even on a small PC screen", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop table");
  await mockApi(page, { user: OWNER });
  for (const width of [1100, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/fno/strategies");
    const list = page.getByTestId("strategy-list");
    await expect(list.getByTestId("card-orb")).toBeVisible();
    const [scroll, client] = await list.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(scroll, `table width at ${width}px`).toBeLessThanOrEqual(client);
    const name = await list.getByRole("button", { name: "Opening range breakout" }).boundingBox();
    expect(name?.width ?? 0, `name column at ${width}px`).toBeGreaterThan(80);
  }
});
