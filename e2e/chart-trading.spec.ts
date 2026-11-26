import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("chart trading: order lines with Rs P&L, drag to modify, ✕ to cancel", async ({ page, isMobile }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  // A pending bracket buy near the chart's last prices.
  await page.evaluate(() =>
    fetch("/api/paper/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "RELIANCE", side: "buy", product: "MIS", kind: "LIMIT", qty: 65, price: "1250.00", target: "1280.00", stop: "1230.00" }),
    }),
  );
  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  const layer = pro.getByLabel("Paper orders on chart");
  const entry = layer.locator('[data-line="entry"]');
  const target = layer.locator('[data-line="target"]');
  const stop = layer.locator('[data-line="stop"]');
  await expect(entry).toBeVisible();
  await expect(entry).toContainText("Buy LMT");
  await expect(entry).toContainText("65");
  await expect(target).toContainText("+₹1,950.00");
  await expect(stop).toContainText("-₹1,300.00");

  // The target sits above the entry, the stop below.
  const [tb, eb, sb] = await Promise.all([target.boundingBox(), entry.boundingBox(), stop.boundingBox()]);
  if (!tb || !eb || !sb) throw new Error("labels not placed");
  expect(tb.y).toBeLessThan(eb.y);
  expect(eb.y).toBeLessThan(sb.y);

  if (!isMobile) {
    // Drag the target up: a PATCH with the new target price.
    await target.hover({ position: { x: 20, y: 11 } });
    await page.mouse.down();
    await page.mouse.move(tb.x + 20, tb.y - 30, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => calls.some((c) => c.method() === "PATCH" && /"target":"\d+\.\d\d"/.test(c.postData() ?? ""))).toBe(true);
    await expect(page.getByText(/TP moved to/)).toBeVisible();
    const moved = calls.find((c) => c.method() === "PATCH")?.postDataJSON() as { target: string };
    expect(Number(moved.target)).toBeGreaterThan(1280);
  }

  // ✕ on the stop removes it; ✕ on the entry cancels the order.
  await stop.getByRole("button", { name: "Remove SL" }).click();
  await expect.poll(() => calls.some((c) => c.method() === "PATCH" && c.postData()?.includes("clear_stop"))).toBe(true);
  await expect(stop).toHaveCount(0);
  await entry.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByText("Order cancelled")).toBeVisible();
  await expect(layer.locator("[data-line]")).toHaveCount(0);
});

test("chart trading: position line with running P&L and exit, + menu opens a prefilled ticket", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.evaluate(() =>
    fetch("/api/paper/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "RELIANCE", side: "buy", product: "MIS", kind: "MARKET", qty: 10 }),
    }),
  );
  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  const pos = pro.locator('[data-line="position"]');
  await expect(pos).toHaveAttribute("aria-label", "Intraday position 10 @ avg 1020.00");
  await expect(pos).toContainText("+₹10.00");
  // 1020 is below the visible prices, so the label waits at the bottom edge.
  await expect(pos).toHaveAttribute("data-off", "down");
  await pos.getByRole("button", { name: "Exit position" }).click();
  await pos.getByRole("button", { name: "Exit", exact: true }).click();
  await expect(page.getByText("Exit order placed")).toBeVisible();
  await expect(pos).toHaveCount(0);

  if (isMobile) return;
  const chart = pro.getByLabel("RELIANCE chart");
  const box = await chart.boundingBox();
  if (!box) throw new Error("no chart");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await pro.getByRole("button", { name: /Place an order at/ }).click();
  const item = pro.getByRole("menuitem", { name: /^(Buy limit|Sell limit)/ }).first();
  const label = (await item.textContent()) ?? "";
  await item.click();
  const side = label.startsWith("Buy") ? "Buy" : "Sell";
  const ticket = page.getByRole("dialog", { name: `${side} RELIANCE` });
  await expect(ticket).toBeVisible();
  await expect(ticket.getByRole("button", { name: "Limit", exact: true })).toHaveAttribute("aria-pressed", "true");
});
