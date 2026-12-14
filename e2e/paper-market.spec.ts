import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

const SHOTS = process.env.DEMO_SHOTS; // folder for demo screenshots, when set

test("a pending limit order is sent at market in one tap", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/paper");
  await page.evaluate(() =>
    fetch("/api/paper/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol: "RELIANCE", side: "buy", product: "MIS", kind: "LIMIT", qty: 10, price: "1000" }),
    }),
  );
  await page.reload();
  await page.getByRole("button", { name: /Orders/ }).click();
  if (isMobile) await page.getByRole("button", { name: /RELIANCE/ }).first().click();
  const market = page.getByRole("button", { name: "Buy at market" });
  await expect(market).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/market-order-${isMobile ? "phone" : "pc"}.png` });
  await market.click();
  await expect(page.getByText(/Bought 10 RELIANCE @/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy at market" })).toHaveCount(0);
});

test("a holding is sold at market in one tap", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/paper");
  await page.getByRole("button", { name: /Holdings/ }).click();
  let sell;
  if (isMobile) {
    await page.getByRole("button", { name: /5 shares · avg 900\.00/ }).click();
    sell = page.getByRole("dialog", { name: "Stock details" }).getByRole("button", { name: "Sell all 5 at market" });
  } else {
    await page.getByText("5 × 900.00").hover();
    sell = page.getByRole("button", { name: "Sell at market" });
  }
  await expect(sell).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/market-holding-${isMobile ? "phone" : "pc"}.png` });
  await sell.click();
  // nothing is sold before the Yes
  const yes = page.getByRole("button", { name: isMobile ? "Yes, sell all 5" : "Yes, sell" });
  await expect(yes).toBeVisible();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(yes).toHaveCount(0);
  await sell.click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/market-holding-${isMobile ? "phone" : "pc"}-confirm.png` });
  await yes.click();
  await expect(page.getByText(/Sold 5 TCS @/)).toBeVisible();
});
