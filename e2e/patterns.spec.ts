import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("pattern lab: library with structures, chart, focus card and every appearance", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("link", { name: /Pattern Lab/ }).click();
  await expect(page.getByRole("heading", { name: "Candlestick Pattern Lab" })).toBeVisible();
  await expect(page.getByText("Just formed on RELIANCE:")).toBeVisible();

  const lib = page.getByRole("complementary", { name: "Pattern library" });
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("5× seen");
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("80% win");
  await expect(page.getByLabel("Pattern chart")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What worked on RELIANCE" })).toBeVisible();

  await lib.getByRole("button", { name: /Hammer/ }).click();
  const card = page.getByRole("region", { name: "Hammer on RELIANCE" });
  await expect(card.getByRole("img", { name: "Hammer structure" })).toBeVisible();
  await expect(card.getByLabel("Win rate 80%")).toBeVisible();
  await expect(card.getByText("+1.00%")).toBeVisible(); // edge
  await expect(card.getByText("+₹2,780.00")).toBeVisible(); // net P&L after charges
  await expect(card.getByText("4 / 1")).toBeVisible(); // wins / losses
  await expect(page.getByTestId("rules-summary")).toContainText("0.1 ATR buffer");
  const table = page.getByRole("region", { name: "Every appearance" });
  await expect(table.getByRole("row")).toHaveCount(6); // header + 5 hammers
  await table.getByRole("row").nth(1).click();

  const rules = page.getByRole("region", { name: "Trade rules" });
  await rules.getByRole("button", { name: "ATR multiple" }).first().click();
  await rules.getByRole("button", { name: "10Y" }).click();
  await rules.getByRole("switch").click();
  type Body = { sl: string; sl_value: number; years: number; breakeven: boolean };
  await expect
    .poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && ((b: Body) => b.sl === "atr" && b.sl_value === 1.5 && b.years === 10 && b.breakeven)(c.postDataJSON() as Body)))
    .toBe(true);
  await expect(page.getByTestId("rules-summary")).toContainText("stop 1.5 × ATR(14)");
  await lib.getByRole("button", { name: "Bearish" }).click();
  await expect(lib.getByRole("button", { name: /Evening Star/ })).toBeVisible();
  await expect(lib.getByRole("button", { name: /Hammer/ })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("today's patterns screener loads a stock, board shows candle badges, pro chart marks", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest/patterns");
  await page.getByRole("button", { name: /Today's patterns across stocks/ }).click();
  await page.getByRole("button", { name: /TCS Hammer/ }).click();
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { symbol: string }).symbol === "TCS")).toBe(true);

  await page.goto("/board");
  await expect(page.getByText("🕯 Hammer (triggered)")).toBeVisible();

  await page.goto("/stock/RELIANCE?chart=pro");
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  await pro.getByRole("button", { name: "🕯 Patterns" }).click();
  await expect(pro.getByRole("button", { name: "🕯 Patterns" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => calls.some((c) => c.url().includes("/api/patterns/marks?symbol=RELIANCE"))).toBe(true);
});
