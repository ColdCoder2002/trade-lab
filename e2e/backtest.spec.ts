import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("runs a backtest and shows the report", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await expect(page.getByRole("heading", { name: "Backtest" })).toBeVisible();
  await page.getByRole("option", { name: /RSI 30\/70/ }).click();
  // the RSI strategy brings its own 8% stop-loss
  await expect(page.getByLabel("Stop-loss value")).toHaveValue("8");
  await expect(page.getByText("strategy default")).toBeVisible();
  await page.getByRole("button", { name: /Run backtest/ }).click();

  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await expect(page.getByText("+16.00%").first()).toBeVisible();
  await expect(page.getByText(/hit stop and target in the same candle/)).toBeVisible();
  await expect(page.getByText("Test (last 30%)")).toBeVisible();

  const sent = calls.find((r) => r.url().endsWith("/api/backtests") && r.method() === "POST");
  const body = sent?.postDataJSON() as Record<string, unknown>;
  expect(body.strategy_id).toBe("rsi-30-70");
  expect(body.stop_loss).toEqual({ kind: "pct", value: 8, atr_period: 14 });
  expect(body.capital).toBe("1000000");

  await page.getByRole("tab", { name: /Trade list/ }).click();
  await expect(page.getByRole("cell", { name: /Target/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Stop-loss/ })).toBeVisible();
  await page.getByRole("tab", { name: "Charges" }).click();
  await expect(page.getByRole("cell", { name: "STT" })).toBeVisible();
});

test("form problems and server errors are shown", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest?symbol=TCS");
  await page.getByLabel("Capital").fill("0");
  await page.getByRole("button", { name: /Run backtest/ }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(/Capital must be a positive amount/);
  await page.getByLabel("Capital").fill("100000");
  await page.getByRole("button", { name: /Run backtest/ }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(/Not enough candles/);
});

test("trailing stop types can be switched", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByLabel("Trailing type").selectOption("step");
  await expect(page.getByLabel("Step size")).toBeVisible();
  await page.getByLabel("Trailing type").selectOption("indicator_level");
  await expect(page.getByLabel("Trailing line")).toBeVisible();
});

test("backtest page has no horizontal scroll", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await expect(page.getByRole("heading", { name: "Backtest" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("system page shows the storage meter", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/system");
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await expect(page.getByText(/61.2 MB of 500 MB used/)).toBeVisible();
  await expect(page.getByText("Candles: preload set (527)")).toBeVisible();
});
