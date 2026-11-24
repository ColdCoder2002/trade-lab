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

  // risk starts off; the strategy's own 8% stop is only suggested
  await expect(page.getByText(/No SL · No target/)).toBeVisible();
  await page.getByRole("button", { name: /Run backtest/ }).click();

  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await expect(page.getByText("+16.00%").first()).toBeVisible();
  await expect(page.getByText(/hit stop and target in the same candle/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Result labels" })).toHaveAttribute("aria-pressed", "true");
  const zonesBtn = page.getByRole("button", { name: "SL / target zones" });
  await expect(zonesBtn).toHaveAttribute("aria-pressed", "false");
  await zonesBtn.click();
  await expect(zonesBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/winning trade \(\d+\)/)).toBeVisible();
  await page.getByRole("tab", { name: "Tax" }).click();
  await expect(page.getByText("FY 2025-26")).toBeVisible();
  await expect(page.getByText("Rates used: STCG 20%")).toBeVisible();
  await page.getByRole("button", { name: /LTCG exemption/ }).click();
  await expect(page.getByText(/first ₹1.25 lakh of long-term gains/)).toBeVisible();
  await page.getByRole("tab", { name: "Train / test" }).click();
  await expect(page.getByText("Test (last 30%)")).toBeVisible();
  await page.getByRole("button", { name: "More stats" }).click();
  await expect(page.getByText("Total charges")).toBeVisible();

  const sent = calls.find((r) => r.url().endsWith("/api/backtests") && r.method() === "POST");
  const body = sent?.postDataJSON() as Record<string, unknown>;
  expect(body.strategy_id).toBe("rsi-30-70");
  expect(body.stop_loss).toBeNull();
  expect(body.capital).toBe("100000");
  expect((body.sizing as { compounding: boolean }).compounding).toBe(false);

  await expect(page.getByText(/This strategy suggests/)).toContainText("stop-loss 8%");
  await page.getByRole("button", { name: "Run again with them" }).click();
  await expect.poll(() => calls.filter((r) => r.url().endsWith("/api/backtests") && r.method() === "POST").length).toBe(2);
  const again = calls.filter((r) => r.url().endsWith("/api/backtests") && r.method() === "POST")[1].postDataJSON() as Record<string, unknown>;
  expect(again.stop_loss).toEqual({ kind: "pct", value: 8, atr_period: 14 });

  await expect(page.getByText("Average hold")).toBeVisible();

  // trade list: tap a trade to see why it bought and sold
  await page.getByRole("tab", { name: /Trade list/ }).click();
  const first = page.getByRole("button", { name: /#1 · Target/ }).or(page.getByRole("row", { name: /Target/ })).first();
  await first.click();
  await expect(page.getByText("RSI(14) crossed above 30 (28.3 -> 32.3; 30)").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/Target ₹1,040.00 reached/).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/Held 20 days/).filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: "Show this trade on the chart →" }).filter({ visible: true }).click();
  await expect(page.getByText("Trade #1 selected")).toBeVisible();
  await expect(page.getByTestId("trade-card")).toContainText("#1 Long");

  // charges: each one opens to explain itself
  await page.getByRole("tab", { name: "Charges" }).click();
  await page.getByRole("button", { name: /STT \(Securities Transaction Tax\)/ }).click();
  await expect(page.getByText(/Delivery: 0.1% on both buy and sell/)).toBeVisible();
  await expect(page.getByText(/Charged by:/)).toBeVisible();

  // the chart opens on its own page too
  await page.goto("/backtest/chart");
  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await page.getByRole("list", { name: "Trades" }).getByRole("button").nth(1).click();
  await expect(page.getByText("Trade #2")).toBeVisible();
  await expect(page.getByText(/a gap/)).toBeVisible();
});

test("chart page without a backtest says so", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest/chart");
  await expect(page.getByText("No backtest to show yet.")).toBeVisible();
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
  await expect(page.getByTestId("verified-broker_charges")).toContainText("verified 41 days ago · check now");
  await expect(page.getByTestId("verified-tax")).toContainText("verified 3 days ago");
});

test("full-page chart: the trade list scrolls on its own, the chart stays", async ({ page, isMobile }) => {
  test.skip(isMobile, "side-by-side layout is desktop only");
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest?strategy=rsi-30-70&run=1");
  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await page.goto("/backtest/chart");
  const chart = page.getByLabel("Trades on chart");
  await expect(chart).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  const before = (await chart.boundingBox())!.y;
  const list = page.getByRole("list", { name: "Trades" });
  await list.hover();
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  expect((await chart.boundingBox())!.y).toBe(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("full-page chart: a trade opens its details in the side panel and they scroll", async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 560 });
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest?strategy=rsi-30-70&run=1");
  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await page.goto("/backtest/chart");
  await page.getByRole("list", { name: "Trades" }).getByRole("button").first().click();
  const panel = page.getByRole("region", { name: "Trade 1 details" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/Why it bought/)).toBeVisible();
  if (!isMobile) {
    await expect(page.getByRole("list", { name: "Trades" })).toBeHidden();
    const scroller = page.getByTestId("trade-details-scroll");
    await scroller.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(panel.getByText("Total")).toBeInViewport();
  }
  await panel.getByRole("button", { name: "Next trade" }).click();
  await expect(page.getByRole("region", { name: "Trade 2 details" })).toBeVisible();
  await page.getByRole("button", { name: "← All trades" }).click();
  await expect(page.getByRole("list", { name: "Trades" })).toBeVisible();
});

test("monthly returns heatmap", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest?strategy=rsi-30-70&run=1");
  await page.getByRole("tab", { name: "Monthly" }).click();
  const table = page.getByRole("table", { name: "Monthly returns" });
  await expect(table).toBeVisible();
  await expect(table.getByRole("row")).not.toHaveCount(1); // header plus at least one year
});
