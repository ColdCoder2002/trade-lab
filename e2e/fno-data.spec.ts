import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O data page shows contracts, options and candle series", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/system");
  await page.getByRole("link", { name: "F&O data →" }).click();
  await expect(page.getByRole("heading", { name: "F&O data" })).toBeVisible();
  await expect(page.getByTestId("fno-chain")).toContainText("65");
  await expect(page.getByTestId("fno-chain")).toContainText("29 Dec 2026, 26 Jan 2027");
  await expect(page.getByTestId("fno-options")).toContainText("84");
  const rows = isMobile ? page.getByTestId("fno-series-phone").getByRole("listitem") : page.getByRole("row");
  await expect(rows.filter({ hasText: "Nifty 50" })).toContainText("up to date");
  await expect(rows.filter({ hasText: "India VIX" })).toContainText("behind");
  await expect(rows.filter({ hasText: "Nifty futures Dec 2026" })).toContainText("1 min");
  // nothing wider than the screen (phone)
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
  for (const card of await page.locator("main div.rounded-2xl").all()) {
    const box = await card.boundingBox();
    if (box) expect(box.x + box.width).toBeLessThanOrEqual(inner + 1);
  }
});
