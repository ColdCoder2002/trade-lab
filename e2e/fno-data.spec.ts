import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O data page shows contracts, options and candle series", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/system");
  await page.getByRole("link", { name: "F&O data →" }).click();
  await expect(page.getByRole("heading", { name: "F&O data" })).toBeVisible();
  await expect(page.getByTestId("fno-chain")).toContainText("65");
  await expect(page.getByTestId("fno-chain")).toContainText("29 Dec 2026, 26 Jan 2027");
  await expect(page.getByTestId("fno-options")).toContainText("84");
  await expect(page.getByRole("row", { name: /Nifty 50 5 minute/ })).toContainText("up to date");
  await expect(page.getByRole("row", { name: /India VIX Daily/ })).toContainText("behind");
});
