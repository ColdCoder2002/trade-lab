import { expect, test } from "@playwright/test";

import { OWNER, mockApi } from "./mock-api";

test("slash key opens search", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard only");
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(page.getByText("Nifty 50 heatmap")).toBeVisible();
  await page.locator("body").press("/");
  await expect(page.getByLabel("Search query")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Search query")).toHaveCount(0);
});

test("search opens a stock page", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(page.getByText("Nifty 50 heatmap")).toBeVisible();
  await page.getByRole("button", { name: "Search stocks" }).click();
  const box = page.getByLabel("Search query");
  await expect(box).toBeFocused();
  await box.fill("reli");
  await expect(page.getByRole("option", { name: /RELIANCE/ })).toBeVisible();
  await box.press("Enter");
  await expect(page).toHaveURL(/\/stock\/RELIANCE$/);
  await expect(page.getByRole("heading", { name: "Reliance Industries Ltd." })).toBeVisible();
});

test("stock page: ranges, live price, advanced chart", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await expect(page.getByRole("heading", { name: "Reliance Industries Ltd." })).toBeVisible();
  await expect(page.getByText("52W high")).toBeVisible();
  await expect(page.getByRole("link", { name: "Nifty 50" })).toBeVisible();

  await page.getByRole("tab", { name: "1Y" }).click();
  await expect(page.getByRole("tab", { name: "1Y" })).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => calls.some((c) => c.url().includes("range=1y") && c.url().includes("interval=1d")))
    .toBe(true);

  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  await expect(pro).toBeVisible();
  await pro.getByRole("tab", { name: "1h" }).click();
  await expect
    .poll(() => calls.some((c) => c.url().includes("interval=1h")))
    .toBe(true);
  await pro.getByRole("button", { name: /Indicators/ }).click();
  await pro.getByLabel("RSI 14").check();
  await page.keyboard.press("Escape");
  await expect(pro).toHaveCount(0);
});

test("viewed stocks show up in the ticker tape", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/TCS");
  await expect(page.getByRole("heading", { name: /Tata Consultancy/ })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".ticker").getByText("TCS").first()).toBeAttached();
});

test("index page lists constituents", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/index/NIFTY50");
  await expect(page.getByText("Constituents")).toBeVisible();
  await expect(page.getByRole("link", { name: /RELIANCE/ }).first()).toBeVisible();
});

test("unknown symbol shows a friendly message", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/NOPE");
  await expect(page.getByText("Unknown symbol: NOPE")).toBeVisible();
});

test("stock page has no horizontal scroll", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await expect(page.getByText("52W high")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
