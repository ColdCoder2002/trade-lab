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
  await expect(summary).toContainText("Trades tested");
  await expect(summary).not.toContainText("Passed");
  await expect(page.getByTestId("card-orb")).toContainText("+0.25R");
  await expect(page.getByTestId("card-rejection")).toContainText("Not tested yet");
  await expect(page.locator("body")).not.toContainText("PASS");

  const detail = page.getByTestId("strategy-detail");
  await expect(detail).toContainText("Opening range breakout"); // the first one is open
  await expect(detail.getByTestId("r-curve")).toBeVisible();
  await expect(detail.getByTestId("pass-checks")).toContainText("+₹1,50,000");
  await expect(detail).toContainText("26000 CE"); // trades shown right away
  await detail.getByRole("button", { name: "2025", exact: true }).click();
  await expect(detail).toContainText("-1.02R");

  await page.getByTestId("card-sweep").getByRole("button").click();
  await expect(detail).toContainText("Liquidity sweep");
  await expect(detail.getByTestId("pass-checks")).toContainText("✕Test average0.05R");
  await expect(detail).toContainText("3 × one lot risked more than 1.5%");
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
  expect(crashes).toEqual([]);
});

test("F&O strategies on the phone: dropdown rows with the details inside", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/strategies");
  const orb = page.getByTestId("card-orb");
  await expect(orb).toContainText("Alerts on");
  await expect(page.getByTestId("card-sweep")).toContainText("Watch only · no alerts");
  await expect(orb).toContainText("+0.25R");
  await expect(orb.getByTestId("r-curve")).toBeHidden();
  await orb.getByRole("button", { name: /Opening range breakout/ }).click();
  await expect(orb.getByTestId("r-curve")).toBeVisible();
  await expect(orb.getByTestId("pass-checks")).toContainText("+₹1,50,000");
  await orb.getByRole("button", { name: /^Trades/ }).click();
  await expect(orb).toContainText("26000 CE");
  await orb.getByRole("button", { name: "2025", exact: true }).click();
  await expect(orb).toContainText("-1.02R");
  await orb.getByRole("button", { name: /Opening range breakout/ }).click();
  await expect(orb.getByTestId("r-curve")).toBeHidden();
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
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
