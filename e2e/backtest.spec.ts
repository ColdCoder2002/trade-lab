import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("picks a default strategy, reads how it works and runs it", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await expect(page.getByRole("heading", { name: "Backtest" })).toBeVisible();

  await page.getByRole("button", { name: "Choose strategy" }).click();
  const sheet = page.getByRole("dialog", { name: /Default strategies/ });
  await sheet.getByLabel("Search strategies").fill("rsi");
  await sheet.getByRole("button", { name: "Show how it works" }).click();
  await expect(sheet.getByText("RSI 14 rises back above 30.")).toBeVisible();
  await expect(sheet.getByText(/BUY when/)).toBeVisible();
  await sheet.getByRole("button", { name: "Select" }).click();
  await expect(sheet).toBeHidden();

  // risk summary shows the strategy's own 8% stop
  await expect(page.getByText(/SL 8%/)).toBeVisible();
  await page.getByRole("button", { name: /Run backtest/ }).click();

  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await expect(page.getByText("+16.00%").first()).toBeVisible();
  await expect(page.getByText(/hit stop and target in the same candle/)).toBeVisible();
  await page.getByRole("button", { name: "More stats" }).click();
  await expect(page.getByText("Total charges")).toBeVisible();

  const sent = calls.find((r) => r.url().endsWith("/api/backtests") && r.method() === "POST");
  const body = sent?.postDataJSON() as Record<string, unknown>;
  expect(body.strategy_id).toBe("rsi-30-70");
  expect(body.stop_loss).toEqual({ kind: "pct", value: 8, atr_period: 14 });

  await page.getByRole("tab", { name: /Trade list/ }).click();
  await expect(page.getByRole("cell", { name: /Target/ })).toBeVisible();
  await page.getByRole("tab", { name: "Charges" }).click();
  await expect(page.getByRole("cell", { name: "STT" })).toBeVisible();
});

test("info icons explain settings", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("button", { name: /Advanced/ }).click();
  await page.getByRole("button", { name: "What is Slippage %?" }).click();
  await expect(page.getByRole("tooltip")).toContainText("market order");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await page.getByRole("button", { name: /^Risk/ }).click();
  await page.getByRole("button", { name: "What is Trailing stop-loss?" }).click();
  await expect(page.getByRole("tooltip")).toContainText("never moves back");
});

test("builds and runs a custom strategy", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("radio", { name: /^Custom \(/ }).click();
  const builder = page.getByRole("dialog", { name: "New custom strategy" });
  await builder.getByLabel("Strategy name").fill("My RSI dip");
  await builder.getByLabel("Buy when 1 right type").selectOption("value");
  await builder.getByLabel("Buy when 1 right number").fill("30");
  await builder.getByLabel("Buy when 1 left type").selectOption("ind");
  await builder.getByLabel("Buy when 1 left indicator").selectOption("rsi");
  await builder.getByRole("button", { name: "+ Add condition" }).first().click();
  await builder.getByRole("radio", { name: "ANY is enough" }).click();
  await builder.getByRole("button", { name: "Save & use" }).click();
  await expect(builder).toBeHidden();
  await expect(page.getByLabel("My strategy")).toHaveValue("my-rsi-dip");
  await page.getByRole("button", { name: "Show rules" }).click();
  await expect(page.getByText(/RSI\(14\) crosses above 30 OR/)).toBeVisible();

  await page.getByRole("button", { name: /Run backtest/ }).click();
  await expect(page.getByRole("heading", { name: /My RSI dip · RELIANCE/ })).toBeVisible();
  const sent = calls.find((r) => r.url().endsWith("/api/backtests") && r.method() === "POST");
  const body = sent?.postDataJSON() as { strategy_id?: string; strategy: { category: string; entry: { any: unknown[] } } };
  expect(body.strategy_id).toBeUndefined();
  expect(body.strategy.category).toBe("custom");
  expect(body.strategy.entry.any).toHaveLength(2);

  // saved in this browser
  await page.reload();
  await page.getByRole("radio", { name: /Custom \(1\)/ }).click();
  await expect(page.getByLabel("My strategy")).toHaveValue("my-rsi-dip");
});

test("customizes a copy of a default strategy", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("button", { name: "Choose strategy" }).click();
  await page.getByRole("button", { name: "Customize a copy" }).first().click();
  const builder = page.getByRole("dialog", { name: /custom strategy/ });
  await expect(builder.getByLabel("Strategy name")).toHaveValue("My EMA 20/50 crossover");
  await builder.getByRole("button", { name: "Save & use" }).click();
  await expect(page.getByRole("radio", { name: /Custom \(1\)/ })).toBeChecked();
});

test("form problems and server errors are shown", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest?symbol=TCS");
  await page.getByLabel("Capital", { exact: true }).fill("0");
  await page.getByRole("button", { name: /Run backtest/ }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(/Capital must be a positive amount/);
  await page.getByLabel("Capital", { exact: true }).fill("100000");
  await page.getByRole("button", { name: /Run backtest/ }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(/Not enough candles/);
});

test("trailing stop types can be switched", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("button", { name: /^Risk/ }).click();
  await expect(page.getByText(/No trailing/)).toBeVisible(); // off by default
  await page.getByRole("checkbox", { name: "Trailing stop-loss" }).check();
  await expect(page.getByLabel("ATR multiple")).toHaveValue("3");
  await expect(page.getByLabel("Activation")).toHaveValue("5");
  await page.getByLabel("Trailing type").selectOption("step");
  await expect(page.getByLabel("Step size")).toBeVisible();
  await page.getByLabel("Trailing type").selectOption("indicator_level");
  await expect(page.getByLabel("Trailing line")).toBeVisible();
});

test("stock page links to the backtest", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("link", { name: "Backtest it" }).click();
  await expect(page).toHaveURL(/\/backtest\?symbol=RELIANCE/);
  await expect(page.getByLabel("Stock", { exact: true })).toHaveValue("RELIANCE");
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
