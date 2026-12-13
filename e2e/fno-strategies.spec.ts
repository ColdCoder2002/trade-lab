import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O strategies: report cards with PASS / FAIL, train vs test, trades by year", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  await expect(page.getByRole("heading", { name: "Strategies" })).toBeVisible();
  const orb = page.getByTestId("card-orb");
  await expect(orb).toContainText("PASS");
  await expect(orb).toContainText("Watch only · no alerts");
  await expect(page.getByTestId("strategies-summary")).toContainText("Passed");
  await expect(orb.getByTestId("r-curve")).toBeVisible();
  await expect(orb.getByTestId("pass-checks")).toContainText("+₹1,50,000");
  await expect(orb).toContainText("+0.25R");
  const sweep = page.getByTestId("card-sweep");
  await expect(sweep).toContainText("FAIL");
  await expect(sweep.getByTestId("pass-checks")).toContainText("✕Test average0.05R");
  await expect(sweep).toContainText("3 × one lot risked more than 1.5%");
  await expect(page.getByTestId("card-rejection")).toContainText("Not tested yet");
  await expect(page.getByTestId("card-rejection")).toContainText("Results appear after the backtest job runs.");

  await orb.getByRole("button", { name: /Trades/ }).click();
  await expect(orb).toContainText("26000 CE");
  await expect(orb).toContainText("+1.05R");
  await orb.getByRole("button", { name: "2025" }).click();
  await expect(orb).toContainText("-1.02R");
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
  expect(crashes).toEqual([]);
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
});
