import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("signal board: ranked buy and sell signals with their reasons", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/board");
  await expect(page.getByRole("heading", { name: /Signal Board/ })).toBeVisible();
  if (!isMobile) await expect(page.getByRole("navigation").getByRole("link", { name: "Signals" })).toBeVisible();
  const list = page.getByRole("list", { name: "Board" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByLabel("Score 82")).toBeVisible();
  await expect(page.getByText("501", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "70+" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  // the card opens the stock's advanced chart in a new tab; "why" lists the signals
  const card = list.getByRole("link", { name: "Open RELIANCE chart" });
  await expect(card).toHaveAttribute("href", "/stock/RELIANCE?chart=pro");
  await expect(card).toHaveAttribute("target", "_blank");
  await list.getByRole("button", { name: /2 buy signals: why/ }).click();
  await expect(page.getByText("On RELIANCE: 12 trades · 67% wins · PF 1.8 · +45% (buy & hold +30%)").first()).toBeVisible();
  await expect(page.getByText(/buy signal today/)).toBeVisible();
  await expect(list.getByRole("link", { name: "Backtest ↗" }).first()).toHaveAttribute("href", /strategy=rsi-30-70&symbol=RELIANCE/);

  await page.getByRole("tab", { name: "▼ Sell signals" }).click();
  await page.getByRole("button", { name: "Any", exact: true }).click();
  await expect(list.getByText("SBIN")).toBeVisible();
  await expect(page.getByLabel("Board day")).toHaveValue("2026-11-20");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("signal board v2: one-click paper buy from a triggered signal, confirmed in the ticket", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/board");
  const card = page.getByRole("listitem").filter({ hasText: "RELIANCE" });
  await expect(card.getByText(/Triggered · stop 5.0%/)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "TCS" }).getByRole("button", { name: "Paper buy" })).toHaveCount(0);
  await card.getByRole("button", { name: "Paper buy" }).click();
  const ticket = page.getByRole("dialog", { name: "Buy RELIANCE" });
  await expect(ticket).toBeVisible();
  // Rs 10L account, 5% stop: 1% risk = 2L, capped at 10% = 1L -> 74 shares at 1,351.
  await expect(ticket.getByLabel("Quantity")).toHaveValue("74");
  await ticket.getByRole("button", { name: "Buy 74 RELIANCE" }).click();
  await expect(ticket).toBeHidden();
  const sent = calls.find((r) => r.url().endsWith("/api/paper/orders"))?.postDataJSON() as Record<string, unknown>;
  expect(sent).toMatchObject({ symbol: "RELIANCE", side: "buy", product: "CNC", qty: 74, source: "board", journal_entry_id: 7 });
  expect(Number(sent.stop)).toBeGreaterThan(0);
});
