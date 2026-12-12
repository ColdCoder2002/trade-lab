import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O live page: desktop tape, Nifty chart, chain and order box", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  await page.getByRole("link", { name: "F&O" }).first().click();
  await expect(page).toHaveURL(/\/fno$/);

  const strip = page.getByTestId("fno-strip");
  await expect(strip).toContainText("NIFTY 50");
  await expect(strip).toContainText("25,893.25");
  await expect(strip).toContainText("INDIA VIX");
  await expect(page.getByTestId("fno-stats")).toContainText("26,100");
  await expect(page.getByTestId("nifty-chart")).toBeVisible();

  // price-action levels: the day type with its reasons, and the groups on / off
  const chart = page.getByTestId("nifty-chart");
  await chart.getByTestId("day-type").click();
  await expect(page.getByTestId("day-reasons")).toContainText("Narrow CPR");
  await chart.getByRole("button", { name: "Levels" }).click();
  const vwap = page.getByTestId("level-groups").getByLabel("VWAP");
  await expect(vwap).toBeChecked();
  await vwap.uncheck();
  await expect(vwap).not.toBeChecked();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(page.getByTestId("pnl-badge")).toBeVisible();
  await expect(page.getByTestId("day-pnl")).toBeVisible();

  const chain = page.getByTestId("fno-chain");
  await expect(chain.getByRole("row")).toHaveCount(1 + 21 + 1); // header, strikes, spot line
  await expect(chain.getByLabel("Nifty now")).toContainText("25,893.25");
  await expect(page.getByTestId("oi-ce-25900")).toBeVisible();
  await expect(page.getByTestId("oi-chart")).toBeVisible();

  // hover shows the strike details; columns can be added
  await page.getByTestId("chain-pe-25900").hover();
  await expect(page.getByTestId("strike-details")).toContainText("Strike PCR");
  await chain.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("checkbox", { name: "IV" }).check();
  await page.mouse.click(5, 300);
  await expect(chain.getByRole("columnheader", { name: "IV" })).toHaveCount(2);

  // B on a price opens the order box; placing waits for the paper engine
  await page.getByTestId("chain-ce-25900").hover();
  await page.getByRole("button", { name: "Buy 25,900 CE" }).click();
  const box = page.getByTestId("order-box");
  await expect(box).toContainText("25,900");
  await box.getByRole("button", { name: "One lot more" }).click();
  await expect(box).toContainText("Qty 130");
  await box.getByRole("button", { name: "Overnight" }).click();
  // a stop typed in points shows its price level; switched off again before buying
  await box.getByRole("checkbox", { name: "Stop loss" }).check();
  await box.getByRole("group", { name: "Stop loss in" }).getByRole("button", { name: "Pts" }).click();
  await expect(box).toContainText("at ₹");
  await expect(box).toContainText("pts");
  await box.getByRole("checkbox", { name: "Stop loss" }).uncheck();
  await box.getByRole("button", { name: "Buy 2 lots" }).click();
  await expect(box).toHaveCount(0);

  // the paper position shows next to the chain, with Exit
  const panel = page.getByTestId("paper-panel");
  await expect(panel).toContainText("NIFTY 25,900 CE");
  await expect(panel).toContainText("+2 lots");
  await expect(panel).toContainText("Overnight");
  await panel.getByRole("button", { name: "SL/T" }).click();
  const exits = page.getByTestId("exits-form");
  await exits.getByLabel("Stop loss", { exact: true }).fill("80");
  await exits.getByTestId("save-exits").click();
  await expect(panel).toContainText("SL 80.00");
  // the stop can be typed in points or rupees too; switching units keeps the same level
  await panel.getByRole("button", { name: "SL/T" }).click();
  const stopIn = exits.getByRole("group", { name: "Stop loss in" });
  await stopIn.getByRole("button", { name: "Pts" }).click();
  await expect(exits).toContainText("at ₹80.00");
  await stopIn.getByRole("button", { name: "₹" }).click();
  await stopIn.getByRole("button", { name: "Price" }).click();
  await expect(exits.getByLabel("Stop loss", { exact: true })).toHaveValue("80");
  await exits.getByTestId("save-exits").click();
  // folding the chain gives the positions the whole column, and back
  await page.getByRole("button", { name: "Option chain" }).click();
  await expect(page.getByTestId("chain-ce-25900")).toHaveCount(0);
  await expect(panel).toContainText("NIFTY 25,900 CE");
  await page.getByRole("button", { name: "Option chain" }).click();
  await expect(page.getByTestId("chain-ce-25900")).toBeVisible();
  await panel.getByRole("button", { name: "Exit" }).click();
  await expect(panel).toContainText("closed");
  await panel.getByRole("button", { name: "Details" }).click();
  await expect(page.getByTestId("trade-details")).toContainText("Avg buy", { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("trade-details")).toHaveCount(0);
  await panel.getByRole("tab", { name: /Orders/ }).click();
  await expect(panel).toContainText("Exit");

  // a CE opens its own chart tab; its Buy / Sell open the order box too
  await page.getByTestId("chain-ce-25900").click();
  const tab = page.getByRole("tablist").first().getByRole("tab", { selected: true });
  await expect(tab).toContainText("25,900");
  await expect(tab).toContainText("CE");
  await expect(page.getByText("1 lot · 65")).toBeVisible();
  await page.getByRole("button", { name: "SELL", exact: true }).click();
  await expect(page.getByTestId("order-box")).toContainText("Premium to receive");
  await page.keyboard.press("Escape");

  // back to Nifty, close the option tab
  await page.getByRole("tab").first().click();
  await page.getByRole("button", { name: "Close chart" }).click();
  await expect(page.getByRole("button", { name: "Close chart" })).toHaveCount(0);

  // leaving the page removes the charts without touching them afterwards
  await page.getByRole("link", { name: "Equity" }).first().click();
  await page.waitForTimeout(500);
  expect(crashes).toEqual([]);
});

test("F&O live page: phone home, chain, option sheet, order page and paper trade", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno");

  await expect(page.getByTestId("phone-home")).toBeVisible();
  await expect(page.getByTestId("nifty-hero")).toContainText("25,893.25");
  await page.getByRole("button", { name: "Option chain" }).click();
  await expect(page).toHaveURL(/v=chain/);

  const chain = page.getByTestId("phone-chain");
  await expect(chain).toContainText("25,900");
  await expect(page.getByTestId("atm-strike")).toBeVisible();

  // calls scroll left and puts scroll right in step
  const calls = page.getByTestId("calls-scroll");
  const puts = page.getByTestId("puts-scroll");
  const max = await calls.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(max).toBeGreaterThan(0);
  await calls.evaluate((el) => (el.scrollLeft = 0));
  await expect.poll(() => puts.evaluate((el) => Math.round(el.scrollLeft))).toBe(Math.round(max));

  await page.getByRole("button", { name: "Expiry" }).click();
  await page.getByRole("button", { name: /29 Dec 2026/ }).click();

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("switch", { name: "Gamma" }).click();
  await expect(page.getByRole("switch", { name: "Gamma" })).toHaveAttribute("aria-checked", "false");
  await page.mouse.click(10, 10);

  await page.getByTestId("ph-ce-25900").click();
  const sheet = page.getByTestId("option-sheet");
  await expect(sheet).toContainText("25,900 Call");
  await sheet.getByRole("button", { name: "Buy", exact: true }).click();
  await expect(page).toHaveURL(/v=order&t=1010&a=buy/);

  const order = page.getByTestId("phone-order");
  await expect(order).toContainText("Premium to pay");
  // chips add to the count: 1 lot + 10 -> 11, + 10 -> 21
  const ten = page.getByTestId("quick-lots").getByRole("button", { name: "Add 10 lots" });
  await ten.click();
  await expect(page.getByTestId("step-lots")).toHaveText("11");
  await ten.click();
  await expect(page.getByTestId("step-lots")).toHaveText("21");

  // the limit price can be typed; it snaps to the 0.05 tick on leaving the box
  await page.getByRole("button", { name: "Limit" }).click();
  const price = page.getByTestId("step-price");
  await price.fill("98.03");
  await price.blur();
  await expect(price).toHaveValue("98.05");

  await page.getByRole("button", { name: "Depth" }).click();
  await expect(page.getByTestId("depth")).toContainText("101.50");
  await page.mouse.click(10, 10);

  await page.getByTestId("place-order").click();
  await expect(page).toHaveURL(/tab=positions/);

  // the limit order waits: change its price, then send it at market
  await page.getByRole("tab", { name: /Orders/ }).click();
  await page.getByRole("button", { name: "Modify" }).click();
  const modify = page.getByTestId("modify-form");
  await modify.getByLabel("Limit price").fill("99");
  await modify.getByRole("button", { name: "Update price" }).click();
  await expect(page.getByText("Limit 99.00")).toBeVisible();
  await page.getByRole("button", { name: "Modify" }).click();
  await page.getByTestId("modify-form").getByRole("button", { name: "Buy at market" }).click();
  await page.getByRole("tab", { name: /Positions/ }).click();

  const card = page.getByTestId("position-card");
  await expect(card).toContainText("NIFTY 25,900 CE");
  await expect(card).toContainText("21 lots");
  await expect(page.getByTestId("phone-pnl")).toHaveCount(0);

  // stop loss and target added to the open position
  await card.getByRole("button", { name: "Add SL / Target" }).click();
  const exits = page.getByTestId("exits-form");
  await exits.getByLabel("Stop loss", { exact: true }).fill("80");
  await exits.getByLabel("Target", { exact: true }).fill("130");
  await exits.getByTestId("save-exits").click();
  await expect(card).toContainText("Target 130.00");

  await card.getByRole("button", { name: "Exit at market" }).click();
  await expect(card).toHaveCount(0);

  // a closed trade opens its details: prices, what closed it, each charge
  await page.getByTestId("closed-row").click();
  const details = page.getByTestId("trade-details");
  await expect(details).toContainText("Stop loss hit");
  await details.getByRole("button", { name: /Charges/ }).click();
  await expect(page.getByTestId("charges")).toContainText("Brokerage");
  await page.mouse.click(10, 10);

  await page.getByRole("tab", { name: /Orders/ }).click();
  await expect(page.getByTestId("order-timeline")).toContainText("Exit");

  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
});
