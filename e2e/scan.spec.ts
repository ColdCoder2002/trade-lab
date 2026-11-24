import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("scans all strategies on a stock, ranks, filters and links to the full report", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  const link = page.getByRole("link", { name: /Run all strategies on RELIANCE/ });
  await expect(link).toHaveAttribute("href", /\/backtest\/scan\?.*symbol=RELIANCE.*run=1/);

  await page.goto((await link.getAttribute("href")) ?? "");
  await expect(page.getByRole("heading", { name: /Strategy scan/ })).toBeVisible();
  await expect(page.getByTestId("buy-hold-row")).toContainText("+15.98%");
  await expect(page.getByText("Best return")).toBeVisible();
  // cards on phones, a table on desktop
  const swing = page.locator('[aria-label="Swing strategies"]:visible');
  // min 5 trades by default hides the 3-trade EMA row
  await expect(swing.getByText("RSI 30/70 reversal")).toBeVisible();
  await expect(swing.getByText("EMA 20/50 crossover")).toBeHidden();
  await expect(page.getByText(/15m: Not enough candles/)).toBeVisible();
  // cards never push the page wider than the screen (phones)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  // the swing section shows which dates its data covers
  await expect(page.getByText(/1,240 candles/).first()).toBeVisible();

  await expect(page.getByText("Risk vs return")).toBeVisible();
  await page.getByRole("button", { name: "Any", exact: true }).click(); // min trades: any
  await expect(swing.getByText("EMA 20/50 crossover")).toBeVisible();
  const order = await swing.locator("li, tbody tr").allTextContents();
  expect(order.findIndex((t) => t.includes("RSI"))).toBeLessThan(order.findIndex((t) => t.includes("EMA")));

  await page.getByRole("button", { name: "Beats buy & hold" }).click();
  await expect(swing.getByText("EMA 20/50 crossover")).toBeHidden();
  await page.getByRole("button", { name: /Beats buy & hold/ }).click();
  await expect(swing.getByText("EMA 20/50 crossover")).toBeVisible();

  await page.getByLabel("Sort by").selectOption("trades");
  await page.getByRole("button", { name: "Highest first" }).click(); // now lowest first
  const byTrades = await swing.locator("li, tbody tr").allTextContents();
  expect(byTrades.findIndex((t) => t.includes("EMA"))).toBeLessThan(byTrades.findIndex((t) => t.includes("RSI")));

  await swing.getByRole("button", { name: /RSI 30\/70 reversal/ }).click();
  await expect(swing.getByText("Signal 6")).toBeVisible();
  await expect(swing.getByText("Stop-loss 6")).toBeVisible();
  await expect(swing.getByText("none (pure buy / sell rules)")).toBeVisible();
  await expect(swing.getByText("stop-loss 8%")).toBeVisible(); // what the strategy suggests
  const report = swing.getByRole("link", { name: "Open full report ↗" });
  await expect(report).toHaveAttribute("href", /strategy=rsi-30-70.*timeframe=1D/);

  const sent = calls.filter((r) => r.url().endsWith("/api/backtests/scan")).map((r) => r.postDataJSON() as { timeframe: string; strategy_ids: string[]; capital: string });
  expect(sent.find((b) => b.timeframe === "1D")?.strategy_ids).toEqual(["ema-20-50-cross", "rsi-30-70"]);
  expect(sent[0].capital).toBe("100000");
});

test("backtest it from another stock shows that stock, not the last one", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("link", { name: "Backtest it" }).click();
  await expect(page.getByLabel("Stock", { exact: true })).toHaveValue("RELIANCE");
  // move to TCS inside the app (no reload), then back to the backtest
  if (isMobile) await page.getByRole("navigation", { name: "Bottom navigation" }).getByRole("button", { name: "Search" }).click();
  else await page.getByRole("button", { name: "Search stocks" }).click();
  const box = page.getByLabel("Search query");
  await box.fill("tcs");
  await expect(page.getByRole("option", { name: /TCS/ })).toBeVisible();
  await box.press("Enter");
  await expect(page).toHaveURL(/\/stock\/TCS$/, { timeout: 20_000 });
  await page.getByRole("link", { name: "Backtest it" }).click();
  await expect(page).toHaveURL(/\/backtest\?symbol=TCS/);
  await expect(page.getByLabel("Stock", { exact: true })).toHaveValue("TCS");
});
