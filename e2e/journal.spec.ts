import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("journal tabs: signal board results, more stats, own picks, notes with reviews and change log", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/journal");
  await expect(page.getByRole("heading", { name: "Journal", exact: true })).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Journal sections" });
  await expect(tabs.getByRole("tab")).toHaveText(["Candlestick", "Signal Board", "My Picks", "Notes"]);
  await expect(tabs.getByRole("tab", { name: "Candlestick" })).toHaveAttribute("aria-selected", "true");

  await tabs.getByRole("tab", { name: "Signal Board" }).click();
  await expect(page).toHaveURL(/tab=board/);
  await expect(page.getByRole("heading", { name: /Signal Journal/ })).toBeVisible();
  await expect(page.getByText(/too early \(2\/50\)/).first()).toBeVisible();
  await expect(page.getByText("Tracked")).toBeVisible();
  const entries = page.getByRole("list", { name: "Journal entries" });
  await expect(entries.getByRole("listitem")).toHaveCount(3);
  // the breakdowns wait under "More stats"
  await expect(page.getByText("By score")).toBeHidden();
  await page.getByText("More stats").click();
  await expect(page.getByText("By score")).toBeVisible();

  await page.getByRole("radio", { name: "Sell", exact: true }).click();
  await expect(entries.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("radio", { name: "5 days" }).click();
  await expect(page.getByText("+4.00%").first()).toBeVisible(); // a 4% fall is a gain for a sell signal
  await page.getByRole("radio", { name: "Buy + sell" }).click();
  await page.getByRole("radio", { name: "Full trade" }).click();
  await expect(page.getByText("Avg trade")).toBeVisible();
  await expect(entries.getByText(/Out on 2026-12-30 by trailing stop after 26 days/)).toBeVisible();

  await tabs.getByRole("tab", { name: "My Picks" }).click();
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

  await tabs.getByRole("tab", { name: "Notes" }).click();
  await expect(page.getByText("FY 2026-27 Q3")).toBeVisible();
  await page.getByRole("button", { name: "+ Add change" }).click();
  await page.getByLabel("Change title").fill("Score v2");
  await page.getByLabel("Before").fill("sum of signals");
  await page.getByLabel("After").fill("net evidence");
  await page.getByRole("button", { name: "Save change" }).click();
  await expect(page.getByText("net evidence")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("journal candlestick: one approach at a time, running / waiting / closed, day by day, test progress", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/journal");
  const picker = page.getByRole("button", { name: /Approach B1: change/ });
  await expect(picker).toContainText("Breakout + Target");
  await expect(picker).toContainText("Telegram alerts");

  // this week: the Sunday report's numbers, previous / next week
  const week = page.getByRole("region", { name: "This week" });
  await expect(week).toContainText("30 Nov");
  await expect(week.getByRole("list", { name: "Closed this week" }).getByRole("listitem")).toHaveCount(2);
  await expect(week).toContainText("🏅");
  await expect(week.getByRole("button", { name: "Next week" })).toBeDisabled();
  await week.getByRole("button", { name: "Previous week" }).click();
  await expect(week).toContainText("23 Nov");
  await expect(week.getByRole("button", { name: "Next week" })).toBeEnabled();

  const summary = page.getByRole("region", { name: "Summary" });
  await expect(summary).toContainText("Total profit");
  await expect(summary).toContainText("1 of 2"); // B1 closed: LT won, ITC lost
  const running = page.getByRole("region", { name: "running trades" });
  const hal = running.getByRole("article", { name: "HAL Inverted Hammer" });
  await expect(hal).toContainText("Running · day 6");
  await expect(hal).toContainText("Buy 4,512");
  await hal.getByRole("button", { name: "Day by day" }).click();
  await expect(hal.getByRole("table")).toContainText("bought");
  await hal.getByRole("button", { name: /Why it was bought/ }).click();
  await expect(hal).toContainText("HAL's ★1 pattern");

  await page.getByRole("tab", { name: /Waiting to buy/ }).click();
  await expect(page.getByRole("region", { name: "waiting trades" })).toContainText("Buys only if the price crosses ₹812.4");
  await page.getByRole("tab", { name: /Closed/ }).click();
  await expect(page.getByRole("region", { name: "closed trades" })).toContainText("Target hit");

  // another approach from the dropdown: its own numbers, remembered
  await picker.click();
  await page.getByRole("listbox", { name: "Approach" }).getByRole("option", { name: /A2/ }).click();
  await expect(page.getByRole("button", { name: /Approach A2: change/ })).toContainText("Open + Trailing");

  const test = page.getByRole("region", { name: "Test progress" });
  await expect(test).toContainText("Too early to pick a winner");
  await expect(test.getByRole("button", { name: /Breakout \+ Target/ })).toContainText("/ 40 closed");
  await test.getByRole("button", { name: /Breakout \+ Target/ }).click();
  await expect(page.getByRole("button", { name: /Approach B1: change/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
