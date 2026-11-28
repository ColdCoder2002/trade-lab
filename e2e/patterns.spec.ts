import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("pattern lab: type a stock, every candle pattern, trade taken or not, win rate", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("link", { name: /Pattern Lab|Candlestick/ }).first().click();
  await expect(page.getByRole("heading", { name: "Candlestick pattern backtest" })).toBeVisible();
  await expect(page.getByTestId("rule")).toContainText("Stop-loss 8% away");
  await expect(page.getByText("Just formed on RELIANCE:")).toBeVisible();

  const lib = page.getByRole("complementary", { name: "Pattern library" });
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("5× seen");
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("75% win");
  await expect(page.getByLabel("Pattern chart")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What worked on RELIANCE" })).toBeVisible();

  await lib.getByRole("button", { name: /Hammer/ }).click();
  const card = page.getByRole("region", { name: "Hammer on RELIANCE" });
  await expect(card.getByLabel("Win rate 75%")).toBeVisible();
  await expect(card.getByText("3 win · 1 loss")).toBeVisible();
  await expect(card.getByText("4 up · 1 down")).toBeVisible();
  const table = page.getByRole("region", { name: "Every appearance" });
  const wide = (page.viewportSize()?.width ?? 0) >= 640;
  // a table on wider screens, one card per appearance on a phone (6 hammers either way)
  const items = wide ? table.getByRole("row").filter({ hasNot: page.getByRole("columnheader") }) : table.getByRole("list", { name: "Appearances" }).getByRole("button");
  await expect(items).toHaveCount(6);
  await expect(items.nth(0)).toContainText("Not taken · no swing above");
  await items.nth(1).click();
  await expect(page.getByTestId("picked")).toContainText("SL ₹");
  await expect(page.getByTestId("picked")).toContainText("Target hit");

  await page.getByRole("button", { name: "15Y" }).click();
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { years: number }).years === 15)).toBe(true);
  await lib.getByRole("button", { name: "Bearish" }).click();
  await expect(lib.getByRole("button", { name: /Evening Star/ })).toBeVisible();
  await expect(lib.getByRole("button", { name: /Hammer/ })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("patterns page: which stock has which pattern, filter by pattern; board badges; pro chart marks", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/patterns");
  await expect(page.getByRole("heading", { name: "Candlestick patterns" })).toBeVisible();
  const stocks = page.getByRole("region", { name: "Stocks with patterns" });
  await expect(stocks.getByRole("link")).toHaveCount(3);
  await page.getByRole("group", { name: "Pattern state" }).getByRole("button", { name: "Forming" }).click();
  await expect(stocks.getByRole("link")).toHaveCount(2);
  await page.getByRole("group", { name: "Pattern state" }).getByRole("button", { name: "All" }).click();
  const lib = page.getByRole("region", { name: "All patterns" });
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("1 stock now");
  await lib.getByRole("button", { name: /Evening Star/ }).click();
  await expect(stocks.getByRole("link")).toHaveCount(1);
  await expect(stocks.getByRole("link").first()).toHaveAttribute("href", "/backtest/patterns?symbol=SBIN&pattern=evening_star");
  await stocks.getByRole("link").first().click();
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { symbol: string }).symbol === "SBIN")).toBe(true);

  await page.goto("/board");
  await expect(page.getByText("🕯 Hammer (triggered)")).toBeVisible();

  await page.goto("/stock/RELIANCE?chart=pro");
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  await pro.getByRole("button", { name: "🕯 Patterns" }).click();
  await expect(pro.getByRole("button", { name: "🕯 Patterns" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => calls.some((c) => c.url().includes("/api/patterns/marks?symbol=RELIANCE"))).toBe(true);
});

test("patterns page keeps the home filters; the Lab follows the stock picked each time", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/patterns?side=bear");
  const stocks = page.getByRole("region", { name: "Stocks with patterns" });
  await expect(page.getByRole("group", { name: "Pattern side" }).getByRole("button", { name: "Bearish" })).toHaveAttribute("aria-pressed", "true");
  await expect(stocks.getByRole("link")).toHaveCount(1);
  await page.getByRole("group", { name: "Pattern side" }).getByRole("button", { name: "All" }).click();
  await expect(page).toHaveURL(/\/patterns$/); // the filter lives in the URL, so Back keeps it

  // open one stock, come back, open another: the Lab must show the second one
  await stocks.getByRole("link", { name: /SBIN/ }).click();
  await expect(page.getByText("SBIN · State Bank of India")).toBeVisible();
  await page.goBack();
  await stocks.getByRole("link", { name: /TCS/ }).click();
  await expect(page.getByText(/^TCS · /)).toBeVisible();
  await expect(page).toHaveURL(/symbol=TCS&pattern=hammer/);
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { symbol: string }).symbol === "TCS")).toBe(true);
});

test("pattern lab: a too-close target says why, columns split, phone shows cards", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest/patterns?symbol=RELIANCE&pattern=hammer");
  await page.setViewportSize({ width: 1280, height: 900 });
  const table = page.getByRole("region", { name: "Every appearance" });
  await expect(table.getByRole("columnheader", { name: "Entry" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Target" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Pattern" })).toHaveCount(0); // one pattern focused
  await expect(table.getByRole("table").getByText("Not taken · target too close (2.10% away, min 5%)")).toBeVisible();
  await expect(page.getByText("Type a stock: see every candle pattern")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("list", { name: "Appearances" })).toBeVisible();
  await expect(table.getByRole("table")).toBeHidden();
  await expect(table.getByRole("list", { name: "Appearances" }).getByText("Not taken · target too close (2.10% away, min 5%)")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
