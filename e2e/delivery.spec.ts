import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("pro chart: yellow D shows delivery, ▾ picks the views; Buy / Sell sit under the chart", async ({ page }, info) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE?chart=pro");
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  const d = pro.getByRole("button", { name: "Delivery data" });
  await expect(d).toHaveAttribute("aria-pressed", "false"); // off until turned on
  expect(calls.some((c) => c.url().includes("/api/delivery"))).toBe(false);

  // Buy / Sell moved from the header to the trade bar under the chart
  const buy = pro.getByRole("button", { name: "Buy", exact: true });
  const header = await d.boundingBox();
  const buyBox = await buy.boundingBox();
  expect(buyBox!.y).toBeGreaterThan(header!.y + 200);

  await d.click();
  await expect(d).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => calls.some((c) => c.url().includes("/api/delivery?symbol=RELIANCE"))).toBe(true);
  await expect(pro.getByText(/📦 Delivered .* · \d+%/)).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath(`delivery-${info.project.name}.png`) });

  await pro.getByRole("button", { name: "Delivery views" }).click();
  const menu = page.getByRole("menu", { name: "Delivery on the chart" });
  const items = menu.getByRole("menuitemcheckbox");
  await expect(items).toHaveText([/Delivered volume/, /Spike marks/, /Heat strip/]);
  await expect(items.nth(2)).toHaveAttribute("aria-checked", "true");
  await items.nth(2).click();
  await expect(items.nth(2)).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  // remembered; weekly candles sum their days; intraday has no delivery
  await page.reload();
  const chart = page.getByRole("dialog", { name: /advanced chart/ });
  const again = chart.getByRole("button", { name: "Delivery data" });
  await expect(again).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  await chart.getByRole("tab", { name: "1W" }).click();
  await expect(again).toBeEnabled();
  await expect(chart.getByText(/📦 Delivered .* · \d+%/)).toBeVisible();
  await chart.getByRole("tab", { name: "1h" }).click();
  await expect(again).toBeDisabled();
});
