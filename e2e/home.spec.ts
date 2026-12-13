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
  await expect(
    page.getByRole("heading", { name: /NSE trading lab/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  await expect(
    page.getByText("Paper trading only · no real orders"),
  ).toBeVisible();
});

test("login shows the dashboard and logout returns to login", async ({
  page,
  isMobile,
}) => {
  const calls = await mockApi(page);
  await page.goto("/");
  await fillLogin(page);
  await expect(page.getByRole("heading", { name: /Nifty 50/ })).toBeVisible();

  // MPIN and TOTP travel only in the POST body, never in a URL.
  const login = calls.find((c) => c.url().includes("/api/auth/login"));
  expect(login?.method()).toBe("POST");
  for (const c of calls) expect(c.url()).not.toMatch(/1111|123456/);

  await page.getByRole("button", { name: isMobile ? "More" : "Account", exact: true }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
});

test("wrong credentials show the error and clear the TOTP", async ({
  page,
}) => {
  await mockApi(page, {
    login: { status: 401, error: "Wrong client code, MPIN or TOTP." },
  });
  await page.goto("/");
  await fillLogin(page, "0000");
  await expect(
    page.getByText("Wrong client code, MPIN or TOTP."),
  ).toBeVisible();
  await expect(page.getByLabel(/TOTP/)).toHaveValue("");
});

test("markets home: Nifty pulse, rising / falling list, movers, ★ patterns", async ({ page, isMobile }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Nifty 50/ })).toBeVisible();
  await expect(page.getByRole("figure", { name: "Nifty 50 today" })).toBeVisible();
  // numbered moments of the day under the chart: at least the open
  await expect(page.getByRole("list", { name: "The day so far" }).getByText(/Opened/).first()).toBeVisible();
  if (isMobile) {
    await expect(page.getByRole("link", { name: /The TradeLab Daily.*Metals look ready · 1 post/ })).toHaveAttribute("href", "/daily");
  }

  // the breadth bar opens the stocks: a panel on desktop, a sheet on phones
  await page.getByRole("button", { name: "1 rising, 1 falling: show the stocks" }).click();
  if (isMobile) {
    const sheet = page.getByRole("dialog", { name: "Rising and falling stocks" });
    await expect(sheet.getByRole("link", { name: /RELIANCE/ })).toBeVisible();
    await sheet.getByRole("button", { name: "1 falling" }).click();
    await expect(sheet.getByRole("link", { name: /TCS/ })).toBeVisible();
    await page.keyboard.press("Escape");
  } else {
    const panel = page.getByRole("region", { name: "Rising and falling stocks" });
    await expect(panel.getByRole("link", { name: /RELIANCE/ })).toBeVisible();
    await expect(panel.getByRole("link", { name: /TCS/ })).toBeVisible();
  }
  await expect(page.getByRole("main").getByRole("link", { name: /Nifty Bank/ }).first()).toHaveAttribute("href", "/index/BANKNIFTY");
  await expect(page.getByRole("region", { name: "Sectors" })).toBeVisible();

  const movers = page.getByRole("region", { name: "Top movers" });
  await expect(movers.getByRole("link", { name: /RELIANCE Ltd\./ })).toBeVisible();
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toHaveCount(0);
  await movers.getByRole("button", { name: "Losers" }).click();
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toBeVisible();
  await expect(movers.getByRole("link", { name: /RELIANCE Ltd\./ })).toHaveCount(0);
  await movers.getByLabel("Market cap").selectOption("mid");
  await expect(movers.getByRole("link", { name: /MIDB Ltd\./ })).toBeVisible();
  expect(calls.some((c) => c.url().includes("/api/market/movers?universe=mid"))).toBe(true);
  const all = movers.getByRole("link", { name: /See all losers/ });
  await expect(all).toHaveAttribute("href", "/movers?u=mid&tab=losers");
  await expect(all).toHaveAttribute("target", "_blank");

  // the latest scan's ★ signals only (SBIN formed last)
  const top = page.getByRole("region", { name: "Top patterns" });
  await expect(top).toContainText("★ patterns · 3 Dec");
  await expect(top.getByRole("link", { name: /SBIN Hammer/ })).toHaveAttribute("href", "/stock/SBIN");
  await expect(top.getByRole("link")).toHaveCount(2); // the row and "All"

  // investments and the watchlist have their own tabs on phones
  await expect(page.getByRole("region", { name: "Your investments" })).toHaveCount(isMobile ? 0 : 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("see-all movers page: tabs and market cap like a broker's list", async ({
  page,
}) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/movers?u=large&tab=losers");
  await expect(
    page.getByRole("heading", { name: "Top losers today" }),
  ).toBeVisible();
  const rows = page.getByRole("row");
  await expect(rows).toHaveCount(3); // header + TCS + SBIN
  await expect(rows.nth(1)).toContainText("TCS");
  await page.getByRole("button", { name: "Top by volume" }).click();
  await expect(rows.nth(1)).toContainText("SBIN");
  await expect(rows.nth(1)).toContainText("90,00,000");
  await page.getByRole("button", { name: "52W high" }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("RELIANCE");
  await page.getByLabel("Stock list").selectOption("small");
  await expect(page.getByText(/list is being loaded/)).toBeVisible();
  await expect(page).toHaveURL(/u=small&tab=high52/);
});

test("no horizontal scroll", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("first login asks for the user's own SmartAPI key, sent only in the POST body", async ({
  page,
}) => {
  const calls = await mockApi(page, {
    login: {
      status: 400,
      code: "api_key_required",
      error: "First login: enter your own SmartAPI key.",
    },
  });
  await page.goto("/");
  await expect(page.getByLabel("Your SmartAPI key")).toHaveCount(0);
  await fillLogin(page);
  await expect(
    page.getByText("First login: enter your own SmartAPI key."),
  ).toBeVisible();
  await expect(page.getByLabel("Your SmartAPI key")).toBeVisible();

  await page.getByLabel("Your SmartAPI key").fill("friendKey22");
  await page.getByLabel(/TOTP/).fill("123456");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  const posts = calls.filter((c) => c.url().includes("/api/auth/login"));
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].postDataJSON()).toMatchObject({ api_key: "friendKey22" });
  expect(posts[0].postDataJSON()).not.toHaveProperty("api_key");
  for (const c of calls) expect(c.url()).not.toContain("friendKey22");
});

test("the key field can be opened to change the key", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: "New or changed SmartAPI key?" })
    .click();
  await expect(page.getByLabel("Your SmartAPI key")).toBeVisible();
});

test("a refused SmartAPI key shows a banner that leads to the key field", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.route("**/api/market/overview", (r) =>
    r.fulfill({
      status: 403,
      json: {
        error: {
          code: "api_key_invalid",
          message: 'Angel does not accept your SmartAPI key for market data. Make a new key under "Trading APIs" on smartapi.angelone.in, then log in again with that key.',
        },
      },
    }),
  );
  await page.goto("/");
  const banner = page.getByTestId("key-banner");
  await expect(banner).toContainText("Trading APIs");
  await banner.getByRole("button", { name: "Change SmartAPI key" }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByLabel("Your SmartAPI key")).toBeVisible();
});
