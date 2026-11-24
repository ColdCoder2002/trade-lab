import { expect, test } from "@playwright/test";

import { OWNER, mockApi } from "./mock-api";

async function fillLogin(page: import("@playwright/test").Page, mpin = "1111") {
  await page.getByLabel("Angel client code").fill("owner1");
  await page.getByLabel("MPIN").fill(mpin);
  await page.getByLabel(/TOTP/).fill("123456");
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

test("guest sees the landing page and login form", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /NSE trading lab/ })).toBeVisible();
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  await expect(page.getByText("Paper trading only · no real orders")).toBeVisible();
});

test("login shows the dashboard and logout returns to login", async ({ page, isMobile }) => {
  const calls = await mockApi(page);
  await page.goto("/");
  await fillLogin(page);
  await expect(page.getByRole("heading", { name: OWNER.name })).toBeVisible();
  await expect(page.getByText("Nifty 50 heatmap")).toBeVisible();

  // MPIN and TOTP travel only in the POST body, never in a URL.
  const login = calls.find((c) => c.url().includes("/api/auth/login"));
  expect(login?.method()).toBe("POST");
  for (const c of calls) expect(c.url()).not.toMatch(/1111|123456/);

  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();
  }
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("#mobile-menu")).toHaveCount(0);
});

test("wrong credentials show the error and clear the TOTP", async ({ page }) => {
  await mockApi(page, { login: { status: 401, error: "Wrong client code, MPIN or TOTP." } });
  await page.goto("/");
  await fillLogin(page, "0000");
  await expect(page.getByText("Wrong client code, MPIN or TOTP.")).toBeVisible();
  await expect(page.getByLabel(/TOTP/)).toHaveValue("");
});

test("markets home shows indices, movers and sectors", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Nifty 50/ }).first()).toBeVisible();
  await expect(page.getByText("Top gainers")).toBeVisible();
  await expect(page.getByText("Sectors today")).toBeVisible();
  await expect(page.getByRole("link", { name: /Paper/ }).first()).toHaveAttribute("href", "/paper");
});

test("no horizontal scroll", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
