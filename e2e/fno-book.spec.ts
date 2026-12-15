import { expect, test, type Page } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

async function fits(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
}

test("F&O paper: ₹10 lakh wallet with ₹5 lakh locked, daily P&L heatmap, capital rules", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/paper");
  const funds = page.getByTestId("fno-funds");
  await expect(funds).toContainText("₹10,00,000");
  await expect(funds).toContainText("Locked");
  await expect(funds).toContainText("Trading capital");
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

test("F&O journal: write why a trade was taken", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/fno/journal");
  await expect(page.getByRole("heading", { name: "Journal" })).toBeVisible();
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
  await open.getByRole("button", { name: /Paper trade · 3 lots/ }).click();
  await expect(open.getByRole("link", { name: "Taken ✓" })).toBeVisible();
  await expect(page.getByTestId("call-11")).toContainText("+2.02R");
  const pause = page.getByRole("switch", { name: "Pause today" });
  await pause.click();
  await expect(pause).toHaveAttribute("aria-checked", "true");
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
