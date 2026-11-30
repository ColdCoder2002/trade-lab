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
  const phone = (page.viewportSize()?.width ?? 1280) < 768;
  // phone: the Holdings tab has its own card, so the summary shows on the other tabs
  if (phone) await page.getByRole("button", { name: /Positions/ }).click();
  // summary band: invested and current value, never the account total (that is in Funds)
  const summary = page.getByRole("region", { name: "Paper summary" });
  await expect(summary).toContainText("Invested₹4,500.00");
  await expect(summary).toContainText("Current value");
  await expect(summary).toContainText("₹4,935.00+9.67%");
  await expect(page.getByText("Account value")).toHaveCount(0);
  await expect(page.getByText("RELIANCE").first()).toBeVisible();
  await page.getByRole("button", { name: /Holdings/ }).click();
  // desktop: a table row; phone: a broker-style list
  await expect(page.getByText(phone ? "5 shares · avg 900.00" : "5 × 900.00")).toBeVisible();
  // Groww-style card: value, 1D and total returns, invested; the eye hides amounts.
  await expect(page.getByLabel("Holdings value")).toHaveText("₹4,935.00");
  await expect(page.getByText("+₹435.00").first()).toBeVisible();
  await page.getByRole("button", { name: "Hide amounts" }).click();
  await expect(page.getByLabel("Holdings value")).toHaveText("₹ • • • •");
  await page.getByRole("button", { name: "Show amounts" }).click();
  if (phone) {
    await page.getByRole("button", { name: /tap to switch/ }).click();
    await expect(page.getByText("(+9.67%)").first()).toBeVisible();
    // a stock opens its detail sheet with the investment and Sell / Buy more
    await page.getByRole("button", { name: /5 shares · avg 900\.00/ }).click();
    const sheet = page.getByRole("dialog", { name: "Stock details" });
    await expect(sheet.getByText("Your investment")).toBeVisible();
    await page.keyboard.press("Escape");
  } else {
    await expect(page.getByText("Where it sits")).toBeVisible();
  }
  await page.getByRole("tab", { name: "MTF" }).click();
  await expect(page.getByText("No MTF positions")).toBeVisible();
  await page.getByRole("tab", { name: "Equity" }).click();
  await page.getByRole("button", { name: /Orders/ }).click();
  await expect(page.getByRole("button", { name: /^Executed/ })).toBeVisible();
  await page.getByRole("button", { name: /Positions/ }).click();
  await page.getByRole("button", { name: "Exit", exact: true }).first().click();
  await expect(page.getByText(/Exited RELIANCE/)).toBeVisible();
  await page.getByRole("button", { name: "Funds" }).click();
  await expect(page.getByRole("region", { name: "Account value" })).toBeVisible();
  const sells = page.getByRole("region", { name: "Charges when you sell" });
  await sells.getByRole("button", { name: "If you sell now" }).click();
  await expect(sells.getByText("STT")).toBeVisible();
  await expect(sells.getByText("56.48", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reset wallet" }).click();
  await page.getByRole("button", { name: "Yes, reset" }).click();
  await expect(page.getByText("Wallet reset to ₹10,00,000")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("MTF: buy with 4x funding, see own money, funding and interest", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  const ticket = page.getByRole("dialog", { name: "Buy RELIANCE" });
  await expect(ticket.getByRole("button", { name: /^MTF/ })).toContainText("4x · pay later");
  await ticket.getByRole("button", { name: /^MTF/ }).click();
  await ticket.getByLabel("Quantity").fill("100");
  // Rs 1,02,100 of shares: Rs 25,525 yours, Rs 76,575 funded, 0.041% a day = Rs 31.40.
  await expect(ticket.getByText("Your money (4x)")).toBeVisible();
  await expect(ticket.getByText("₹25,525.00")).toBeVisible();
  await expect(ticket.getByText("₹76,575.00")).toBeVisible();
  await expect(ticket.getByText("₹31.40 / day")).toBeVisible();
  await ticket.getByRole("button", { name: "Buy 100 RELIANCE" }).click();
  await expect(ticket).toBeHidden();

  await page.goto("/paper");
  await page.getByRole("tab", { name: "MTF" }).click();
  await expect(page.getByLabel("MTF value")).toHaveText("₹1,02,100.00");
  await expect(page.getByText(/^Funded/).first()).toBeVisible();
  if ((page.viewportSize()?.width ?? 1280) < 768) {
    await page.getByRole("button", { name: /^RELIANCE/ }).click();
    // the same price chart as a holding, with a link to the full chart
    const sheet = page.getByRole("dialog", { name: "MTF position" });
    await expect(sheet.getByRole("img", { name: "RELIANCE price, 1M" })).toBeVisible();
    await sheet.getByRole("button", { name: "1W" }).click();
    await expect(sheet.getByRole("img", { name: "RELIANCE price, 1W" })).toBeVisible();
    await expect(sheet.getByRole("link", { name: /Open full chart/ })).toHaveAttribute("href", "/stock/RELIANCE");
  } else {
    await page.getByRole("region", { name: "MTF positions" }).getByText("RELIANCE").hover();
  }
  await page.getByRole("button", { name: "Sell", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Sell RELIANCE" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("MTF shows each stock's own leverage, or not available", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/TCS");
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Buy TCS" }).getByRole("button", { name: /^MTF/ })).toContainText("not available");
});

test("auto paper-trading with a kill switch, and Telegram linking", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/paper");
  await page.getByRole("button", { name: "Auto" }).click();
  await expect(page.getByText("Auto paper-trading is OFF")).toBeVisible();
  await page.getByRole("button", { name: /EMA 20\/50 crossover/ }).click();
  await page.getByRole("button", { name: "Nifty Next 50" }).click();
  await page.getByLabel("Amount per trade").fill("25000");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Auto paper-trading is ON")).toBeVisible();
  const put = calls.find((c) => c.method() === "PUT" && c.url().endsWith("/api/paper/auto"))?.postDataJSON();
  expect(put).toEqual({ enabled: true, strategies: ["ema-20-50-cross"], universe: "NIFTYNXT50", per_trade: "25000" });
  await page.getByRole("button", { name: "Kill switch" }).click();
  await expect(page.getByText("Auto paper-trading is OFF")).toBeVisible();

  await page.getByRole("button", { name: "Funds" }).click();
  await page.getByRole("button", { name: "Link Telegram" }).click();
  await expect(page.getByText("/start AB12CD34")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the bot in Telegram" })).toHaveAttribute("href", "https://t.me/tradelab_bot?start=AB12CD34");
});
