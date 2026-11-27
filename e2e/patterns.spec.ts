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
  await expect(table.getByRole("row")).toHaveCount(6); // header + 5 hammers
  await expect(table.getByRole("row").nth(1)).toContainText("Not taken · no swing above");
  await table.getByRole("row").nth(2).click();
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
