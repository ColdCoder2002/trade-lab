import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O live page: desktop tape, Nifty chart, chain and order box", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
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
  await expect(box.getByRole("button", { name: "Buy 2 lots" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);

  // a CE opens its own chart tab; its Buy / Sell open the order box too
  await page.getByTestId("chain-ce-25900").click();
  const tab = page.getByRole("tab", { selected: true });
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
});

test("F&O live page: phone chain, expiry sheet and option page", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await mockApi(page, { user: OWNER });
  await page.goto("/fno");

  const chain = page.getByTestId("phone-chain");
  await expect(chain).toContainText("25,900");
  await expect(chain).toContainText("Call price");
  await expect(chain).toContainText("25,893.25");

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

  await chain.getByText("25,900", { exact: true }).click();
  await expect(page).toHaveURL(/opt=1010/);
  await expect(page.getByText("25,900 CE")).toBeVisible();
  await expect(page.getByTestId("depth")).toContainText("101.50");
  await page.getByRole("button", { name: "PE" }).click();
  await expect(page).toHaveURL(/opt=2010/);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByTestId("phone-chain")).toBeVisible();

  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
});
