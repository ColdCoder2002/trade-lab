import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("scans all strategies on a stock, ranks, filters and links to the full report", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  const link = page.getByRole("link", { name: /Run all strategies on RELIANCE/ });
  await expect(link).toHaveAttribute("href", /\/backtest\/scan\?.*symbol=RELIANCE.*run=1/);

  await page.goto(await link.getAttribute("href") ?? "");
  await expect(page.getByRole("heading", { name: /Strategy scan/ })).toBeVisible();
  const swing = page.getByRole("table", { name: "Swing strategies" });
  await expect(swing.getByTestId("buy-hold-row")).toContainText("+15.98%");
  // min 5 trades by default hides the 3-trade EMA row
  await expect(swing.getByText("RSI 30/70 reversal")).toBeVisible();
  await expect(swing.getByText("EMA 20/50 crossover")).toBeHidden();
  await expect(page.getByText(/15m: Not enough candles/)).toBeVisible();

  await page.getByRole("button", { name: /Filters/ }).click();
  await page.getByLabel("Min trades").fill("0");
  await expect(swing.getByText("EMA 20/50 crossover")).toBeVisible();
  const order = await swing.locator("tbody tr").allTextContents();
  expect(order.findIndex((t) => t.includes("RSI"))).toBeLessThan(order.findIndex((t) => t.includes("EMA")));

  await swing.getByRole("button", { name: /RSI 30\/70 reversal/ }).click();
  await expect(page.getByText("Signal 6 · Stop-loss 6")).toBeVisible();
  const report = page.getByRole("link", { name: "Open full report ↗" });
  await expect(report).toHaveAttribute("href", /strategy=rsi-30-70.*timeframe=1D/);

  const sent = calls.filter((r) => r.url().endsWith("/api/backtests/scan")).map((r) => r.postDataJSON() as { timeframe: string; strategy_ids: string[] });
  expect(sent.find((b) => b.timeframe === "1D")?.strategy_ids).toEqual(["ema-20-50-cross", "rsi-30-70"]);
});
