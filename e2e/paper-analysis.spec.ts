import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("portfolio analysis: value vs invested, XIRR vs Nifty, allocations, tax loss harvesting", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/paper");
  await page.getByRole("link", { name: "Portfolio analysis" }).click();
  await expect(page.getByRole("heading", { name: "Holdings analysis" })).toBeVisible();
  await expect(page.getByText("as of 26 Nov 2026")).toBeVisible();
  // one donut, split by stock, sector or market cap
  const split = page.getByRole("region", { name: "Holdings split" });
  await split.getByRole("button", { name: "Market cap" }).click();
  await expect(split.getByText("Large cap")).toBeVisible();
  await expect(page.getByRole("region", { name: "Returns by stock" }).getByText("Best performer")).toBeVisible();
  await expect(page.getByLabel("Current value", { exact: true })).toHaveText("₹60,765.20");
  await expect(page.getByText("-₹13,978.05 (-18.70%)")).toBeVisible();
  await expect(page.getByText("NIFTY 50 has outperformed your portfolio by 8.33%")).toBeVisible();
  await expect(page.getByText("-3.66%")).toBeVisible();
  await page.getByRole("tab", { name: "6M" }).click();
  await expect(page.getByRole("img", { name: "Current value and invested amount, 6M" })).toBeVisible();
  await page.getByRole("tab", { name: "1D" }).click();
  await expect(page.getByRole("img", { name: "Current value and invested amount, 1D" })).toBeVisible();
  await page.getByRole("tab", { name: "1W" }).click();
  await expect(page.getByRole("img", { name: "Current value and invested amount, 1W" })).toBeVisible();

  const cap = page.getByRole("region", { name: "Market cap" });
  await expect(cap.getByText("5 stocks · 45.74%")).toBeVisible();
  // Tap a segment to see its stocks; each opens the stock page.
  await cap.getByRole("button", { name: /Large cap/ }).click();
  const large = cap.getByRole("list", { name: "Large cap stocks" });
  await expect(large.getByRole("link")).toHaveCount(3);
  await expect(large.getByText("Reliance Industries Ltd.")).toBeVisible();
  await expect(large.getByText("5 shares · 10.20%")).toBeVisible();
  await cap.getByRole("button", { name: /Large cap/ }).click();
  await expect(large).toBeHidden();
  const sectors = page.getByRole("region", { name: "Sector allocation" });
  await sectors.getByRole("button", { name: /Defence/ }).click();
  await expect(sectors.getByRole("link", { name: /Hindustan Aeronautics/ })).toHaveAttribute("href", "/stock/HAL");
  await expect(sectors.getByRole("img").locator("path")).toHaveCount(5);
  await expect(page.getByRole("region", { name: "Asset allocation" })).toHaveCount(0);

  const tax = page.getByRole("region", { name: "Tax loss harvesting" });
  await expect(tax.getByText("₹2,496.00")).toBeVisible();
  await tax.getByRole("button", { name: "Sell" }).click();
  await expect(page.getByRole("dialog", { name: "Sell ZENSARTECH" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Hide amounts" }).click();
  await expect(page.getByLabel("Current value", { exact: true })).toHaveText("₹ • • • •");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
