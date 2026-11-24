import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("one strategy on a whole index, as a portfolio and per stock", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest?strategy=rsi-30-70");
  const link = page.getByRole("link", { name: "Run this strategy on many stocks ↗" });
  await expect(link).toHaveAttribute("href", /\/backtest\/multi\?strategy=rsi-30-70/);
  await page.goto((await link.getAttribute("href")) ?? "");
  await expect(page.getByRole("heading", { name: /Many stocks/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose strategy" })).toContainText("RSI 30/70 reversal");
  await page.getByRole("button", { name: /Run on all stocks/ }).click();

  await expect(page.getByRole("heading", { name: /Results · Nifty 50/ })).toBeVisible();
  await expect(page.getByText(/survivorship bias/)).toBeVisible();
  await expect(page.getByText(/next monthly update a dated copy/)).toBeVisible();
  await expect(page.getByText(/adjusted for splits and bonuses/)).toBeVisible();
  await expect(page.getByText(/shares can only be bought whole/)).toBeHidden(); // ₹5 lakh per stock is plenty
  await expect(page.getByText("Portfolio return")).toBeVisible();
  await expect(page.getByLabel("Portfolio against Nifty 50")).toBeVisible();
  const stocks = page.locator('[aria-label="Stocks"]:visible');
  await expect(stocks.getByText("RELIANCE")).toBeVisible();
  await page.getByText(/1 stock left out/).click();
  await expect(page.getByText(/TCS · not stored yet/)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const sent = calls.find((r) => r.url().endsWith("/api/backtests/multi"))?.postDataJSON() as { symbols: string[]; capital_per_stock: string; use_strategy_risk: boolean };
  expect(sent.symbols).toEqual(["RELIANCE", "TCS"]);
  expect(sent.capital_per_stock).toBe("500000"); // ₹10 lakh split over 2 stocks
  expect(sent.use_strategy_risk).toBe(false);

  // shared capital with max open positions
  await page.getByRole("radio", { name: "Shared capital, max N open" }).click();
  await page.getByLabel("Max open positions").fill("5");
  await page.getByRole("button", { name: /Run on all stocks/ }).click();
  await expect(page.getByText(/missed \(all slots full\)/)).toBeVisible();
  const second = calls.filter((r) => r.url().endsWith("/api/backtests/multi")).at(-1)?.postDataJSON() as { capital_per_stock: string };
  expect(second.capital_per_stock).toBe("200000");

  // too little money per stock: ₹2,000 over 2 stocks is ₹1,000 each
  await page.getByRole("radio", { name: "Equal capital per stock" }).click();
  await page.getByLabel("Capital", { exact: true }).fill("2000");
  await page.getByRole("button", { name: /Run on all stocks/ }).click();
  await expect(page.getByText(/shares can only be bought whole/)).toBeVisible();
  await expect(page.getByText(/1 more cost more than that at times/)).toBeVisible(); // RELIANCE ₹900-1,400
  await expect(page.getByText("₹10,000", { exact: true })).toBeVisible(); // 1,400 x 1.02 x 1 stock, rounded up to ₹10,000
});
