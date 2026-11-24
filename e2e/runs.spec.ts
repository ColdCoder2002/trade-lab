import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("save a run, name and tag it, find it again and open it", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest?strategy=rsi-30-70&run=1");
  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "⤓ Trades CSV" }).click();
  expect((await download).suggestedFilename()).toBe("RELIANCE-rsi-30-70-1D-trades.csv");

  await page.getByRole("button", { name: "☆ Save run" }).click();
  await expect(page.getByRole("button", { name: "★ Saved" })).toBeVisible();
  await page.getByRole("button", { name: "✎ Name & notes" }).click();
  const sheet = page.getByRole("dialog", { name: "Run details" });
  await sheet.getByLabel("Run name").fill("RSI on Reliance");
  await sheet.getByLabel("Run tags").fill("swing, idea");
  await sheet.getByLabel("Run notes").fill("Good in sideways years");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet).toBeHidden();

  await page.getByRole("link", { name: "★ Saved runs" }).click();
  await expect(page.getByRole("heading", { name: "Saved runs" })).toBeVisible();
  const list = page.getByRole("list", { name: "Runs list" });
  await expect(list.getByRole("link", { name: "RSI on Reliance" })).toBeVisible();
  await expect(list.getByText("Good in sideways years")).toBeVisible();
  await page.getByRole("button", { name: "#idea" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByLabel("Search runs").fill("tcs");
  await expect(page.getByText("No run matches.")).toBeVisible();
  await page.getByLabel("Search runs").fill("");

  await list.getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/backtest\?open=1/);
  await expect(page.getByRole("heading", { name: /RSI 30\/70 reversal · RELIANCE/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "★ Saved" })).toBeVisible();

  // unsave: it moves to Recent, where it can be deleted
  await page.getByRole("button", { name: "★ Saved" }).click();
  await page.goto("/backtest/runs");
  await expect(page.getByText(/Nothing saved yet/)).toBeVisible();
  await page.getByRole("tab", { name: "Recent (30 days)" }).click();
  await page.getByRole("button", { name: /^Delete RSI on Reliance/ }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No backtests in the last 30 days.")).toBeVisible();
});

test("own broker charges can be added and used", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("button", { name: "+ Add my own broker charges" }).click();
  const sheet = page.getByRole("dialog", { name: "My broker charges" });
  await sheet.getByLabel("Broker name").fill("Dhan");
  await sheet.getByRole("button", { name: "₹ per order" }).first().click();
  await sheet.getByLabel("Delivery (CNC) rupees per order").fill("0");
  await sheet.getByRole("button", { name: "Save charges" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByLabel("Broker", { exact: true })).toHaveValue("my");
  await expect(page.getByRole("option", { name: "My charges: Dhan" })).toBeAttached();
  await page.getByRole("button", { name: /Run backtest/ }).click();
  await expect(page.getByRole("heading", { name: /· RELIANCE/ })).toBeVisible();
  const sent = calls.find((r) => r.url().endsWith("/api/backtests") && r.method() === "POST");
  expect((sent?.postDataJSON() as { broker: string }).broker).toBe("my");
  const put = calls.find((r) => r.url().endsWith("/api/backtests/broker-profile") && r.method() === "PUT");
  expect((put?.postDataJSON() as { cnc: { flat: string } }).cnc.flat).toBe("0");
});
