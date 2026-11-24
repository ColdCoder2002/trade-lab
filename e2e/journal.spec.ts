import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("signal journal: results, breakdowns, own picks and change log", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/journal");
  await expect(page.getByRole("heading", { name: /Signal Journal/ })).toBeVisible();
  await expect(page.getByText(/too early \(2\/50\)/).first()).toBeVisible();
  await expect(page.getByText("Tracked")).toBeVisible();
  await expect(page.getByText("By score")).toBeVisible();
  await expect(page.getByText("FY 2026-27 Q3")).toBeVisible();
  const entries = page.getByRole("list", { name: "Journal entries" });
  await expect(entries.getByRole("listitem")).toHaveCount(3);

  await page.getByRole("radio", { name: "Sell", exact: true }).click();
  await expect(entries.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("radio", { name: "5 days" }).click();
  await expect(page.getByText("+4.00%").first()).toBeVisible(); // a 4% fall is a gain for a sell signal
  await page.getByRole("radio", { name: "Buy + sell" }).click();
  await page.getByRole("radio", { name: "Full trade" }).click();
  await expect(page.getByText("Avg trade")).toBeVisible();
  await expect(entries.getByText(/Out on 2026-12-30 by trailing stop after 26 days/)).toBeVisible();
  await expect(page.getByText("By size")).toBeVisible();
  await expect(page.getByText("Small cap").first()).toBeVisible();

  await page.getByRole("button", { name: "+ Add my pick" }).click();
  const sheet = page.getByRole("dialog", { name: "Add my pick" });
  await sheet.getByLabel("Stock").fill("TCS");
  await sheet.getByLabel("Stock").press("Enter");
  await expect(sheet.getByLabel("Target %")).toHaveAttribute("placeholder", "none");
  await sheet.getByLabel("Reason").fill("Results beat, base breakout");
  await sheet.getByRole("button", { name: "Add to journal" }).click();
  await expect(sheet).toBeHidden();
  await expect(entries.getByText("“Results beat, base breakout”")).toBeVisible();
  const sent = calls.find((r) => r.url().endsWith("/api/journal") && r.method() === "POST")?.postDataJSON() as { symbol: string; side: string };
  expect(sent).toMatchObject({ symbol: "TCS", side: "bull", sl_pct: null, target_pct: null });
  await expect(page.getByRole("button", { name: /Edit|Delete/ })).toHaveCount(0);

  await page.getByRole("button", { name: "+ Add change" }).click();
  await page.getByLabel("Change title").fill("Score v2");
  await page.getByLabel("Before").fill("sum of signals");
  await page.getByLabel("After").fill("net evidence");
  await page.getByRole("button", { name: "Save change" }).click();
  await expect(page.getByText("net evidence")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
