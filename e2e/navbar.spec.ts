import { expect, test } from "@playwright/test";

import { OWNER, mockApi } from "./mock-api";

test("desktop nav marks the current page", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop only");
  await mockApi(page);
  await page.goto("/");
  const nav = page.getByRole("navigation");
  await expect(nav.getByRole("link", { name: "Markets" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Sectors" }).click();
  await expect(page).toHaveURL(/\/sectors$/);
  await expect(nav.getByRole("link", { name: "Sectors" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Login required")).toBeVisible();
});

test("phone More sheet opens, navigates and closes", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await mockApi(page);
  await page.goto("/");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet.getByTitle(/NSE cash market is (open|closed)/)).toContainText(/Open|Closed/);
  await sheet.getByRole("link", { name: "Sectors" }).click();
  await expect(page).toHaveURL(/\/sectors$/);
  await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
  await expect(page.getByText("Login required")).toBeVisible();
});

test("market status shows open or closed", async ({ page, isMobile }) => {
  test.skip(isMobile, "phone shows it in the More sheet");
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByTitle(/NSE cash market is (open|closed)/)).toContainText(/Open|Closed/);
});

test("theme toggle switches and remembers", async ({ page, isMobile }) => {
  await mockApi(page);
  await page.goto("/");
  if (isMobile) await page.getByRole("button", { name: "More", exact: true }).click();
  const html = page.locator("html");
  const before = await html.getAttribute("data-theme");
  const next = before === "light" ? "dark" : "light";
  await page.getByRole("button", { name: /Switch to (light|dark) theme/ }).click();
  await expect(html).toHaveAttribute("data-theme", next);
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", next);
});

test("mobile bottom tabs navigate", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  const tabs = page.getByRole("navigation", { name: "Bottom navigation" });
  await tabs.getByRole("link", { name: "Watchlist" }).click();
  await expect(page).toHaveURL(/\/watchlist$/);
  await expect(tabs.getByRole("link", { name: "Watchlist" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link")).toHaveText(["Markets", "Backtest", "F&O", "Watchlist", "Paper"]);
  await expect(page.getByRole("button", { name: "Search stocks" })).toBeVisible();
  await tabs.getByRole("link", { name: "Backtest" }).click();
  await expect(page).toHaveURL(/\/backtest$/);
});
