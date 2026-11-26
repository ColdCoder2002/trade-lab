import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("paper trading: ticket from the stock page, positions, orders, exit and reset", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  const ticket = page.getByRole("dialog", { name: "Buy RELIANCE" });
  await expect(ticket).toBeVisible();
  await ticket.getByRole("button", { name: /Intraday/ }).click();
  await ticket.getByLabel("Quantity").fill("10");
  await expect(ticket.getByText("Margin (5x)")).toBeVisible();
  await ticket.getByRole("button", { name: "Target" }).click();
  await ticket.getByRole("button", { name: "Stop-loss" }).click();
  const legs = ticket.getByRole("textbox");
  await legs.nth(1).fill("4");
  await legs.nth(2).fill("2");
  await expect(ticket.getByText("1 : 2.00")).toBeVisible();
  await ticket.getByRole("button", { name: "Buy 10 RELIANCE" }).click();
  await expect(ticket).toBeHidden();
  await expect(page.getByText(/Buy 10 RELIANCE filled/)).toBeVisible();
  const sent = calls.find((r) => r.url().endsWith("/api/paper/orders"))?.postDataJSON() as Record<string, unknown>;
  expect(sent).toMatchObject({ symbol: "RELIANCE", side: "buy", product: "MIS", kind: "MARKET", qty: 10, target: "1052.48", stop: "991.76" });

  await page.goto("/paper");
  await expect(page.getByRole("heading", { name: "Paper trading" })).toBeVisible();
  await expect(page.getByText("Account value")).toBeVisible();
  await expect(page.getByText("RELIANCE").first()).toBeVisible();
  await page.getByRole("button", { name: /Holdings/ }).click();
  await expect(page.getByText("5 shares · avg 900.00")).toBeVisible();
  // Groww-style card: value, 1D and total returns, invested; the eye hides amounts.
  await expect(page.getByLabel("Holdings value")).toHaveText("₹4,935.00");
  await expect(page.getByText("+₹435.00")).toBeVisible();
  await page.getByRole("button", { name: "Hide amounts" }).click();
  await expect(page.getByLabel("Holdings value")).toHaveText("₹ • • • •");
  await page.getByRole("button", { name: "Show amounts" }).click();
  await page.getByRole("button", { name: /tap to switch/ }).click();
  await expect(page.getByText("(9.67%)").first()).toBeVisible();
  await page.getByRole("tab", { name: "MTF" }).click();
  await expect(page.getByText("MTF: Margin Trading Facility")).toBeVisible();
  await page.getByRole("tab", { name: "Equity" }).click();
  await page.getByRole("button", { name: /Orders/ }).click();
  await expect(page.getByText("Executed / closed")).toBeVisible();
  await page.getByRole("button", { name: /Positions/ }).click();
  await page.getByRole("button", { name: "Exit" }).click();
  await expect(page.getByText(/Exited RELIANCE/)).toBeVisible();
  await page.getByRole("button", { name: "Funds" }).click();
  await page.getByRole("button", { name: "Reset wallet" }).click();
  await page.getByRole("button", { name: "Yes, reset" }).click();
  await expect(page.getByText("Wallet reset to ₹10,00,000")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
