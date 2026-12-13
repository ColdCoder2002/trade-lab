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
  await expect(page.getByRole("heading", { name: OWNER.name })).toBeVisible();
  await expect(page.getByText("Nifty 50 heatmap")).toBeVisible();

  // MPIN and TOTP travel only in the POST body, never in a URL.
  const login = calls.find((c) => c.url().includes("/api/auth/login"));
  expect(login?.method()).toBe("POST");
  for (const c of calls) expect(c.url()).not.toMatch(/1111|123456/);

  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(
      page.getByRole("button", { name: "Close menu" }),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.getByLabel("Angel client code")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("#mobile-menu")).toHaveCount(0);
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

test("markets home: heatmap on top, movers by market cap, candle patterns, tools", async ({
  page,
}) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: /Nifty 50/ }).first(),
  ).toBeVisible();
  await expect(page.getByText("Nifty 50 heatmap")).toBeVisible();
  await expect(page.getByText("Sectors today")).toBeVisible();

  const movers = page.getByRole("region", { name: "Top movers" });
  await expect(
    movers.getByRole("link", { name: /RELIANCE Ltd\./ }),
  ).toBeVisible();
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toHaveCount(0);
  await movers.getByRole("button", { name: "Losers" }).click();
  await expect(movers.getByRole("link", { name: /TCS Ltd\./ })).toBeVisible();
  await expect(
    movers.getByRole("link", { name: /RELIANCE Ltd\./ }),
  ).toHaveCount(0);
  await movers.getByLabel("Market cap").selectOption("mid");
  await expect(movers.getByRole("link", { name: /MIDB Ltd\./ })).toBeVisible();
  expect(
    calls.some((c) => c.url().includes("/api/market/movers?universe=mid")),
  ).toBe(true);
  const all = movers.getByRole("link", { name: /See all losers/ });
  await expect(all).toHaveAttribute("href", "/movers?u=mid&tab=losers");
  await expect(all).toHaveAttribute("target", "_blank");

  const pats = page.getByRole("region", { name: "Candlestick patterns" });
  const stock = (s: string) => pats.getByRole("listitem").filter({ hasText: s });
  await expect(stock("TCS")).toContainText("◔ Forming · 27 Nov · live");
  // one card per stock, broke out first, with its small chart
  await expect(pats.getByRole("list", { name: "Stocks" }).getByRole("listitem").first()).toContainText("AAVAS");
  await expect(stock("AAVAS")).toContainText("↗ Broke out · 25 → 26 Nov");
  await expect(stock("AAVAS")).toContainText("Bullish ×2");
  // best pattern on top, the other one in a dropdown
  await expect(stock("AAVAS")).not.toContainText("Three Outside Up");
  const more = stock("AAVAS").getByRole("button", { name: /1 more pattern/ });
  await expect(more).toContainText("Best 3/7");
  await more.click();
  await expect(stock("AAVAS")).toContainText("Three Outside Up");
  await expect(stock("AAVAS")).toContainText("✓ Confirmed · 26 Nov");
  await stock("AAVAS").getByRole("button", { name: "Hide patterns" }).click();
  await expect(stock("AAVAS")).not.toContainText("Three Outside Up");
  await expect(stock("AAVAS").locator("svg rect")).not.toHaveCount(0);
  // hover (or tap) explains the status
  await stock("AAVAS").getByRole("button", { name: "↗ 25 → 26 Nov: what it means" }).click();
  await expect(page.getByRole("tooltip")).toContainText("On 26 Nov the price closed above the pattern's high");
  await pats.getByRole("button", { name: "Confirmed: what it means" }).click();
  await expect(page.getByRole("tooltip")).toContainText("the pattern is complete");
  // N/7 after each pattern: click for the 7 checks, checked on the day the pattern formed
  await stock("AAVAS").getByRole("button", { name: "Strong: 5 of 7 confirmations for Bullish Engulfing" }).click();
  const checks = page.getByRole("dialog", { name: "Bullish Engulfing: confirmations" });
  await expect(checks).toContainText("Checked at the 25 Nov close");
  await expect(checks).toContainText("2.4× avg");
  await expect(checks).toContainText("₹1600.00 · 0.6% away");
  await expect(checks).toContainText("High volume and delivery, uptrend, at support; but not oversold, market falling.");
  await expect(checks).toContainText("↗ Broke out 26 Nov");
  await page.keyboard.press("Escape");
  await expect(checks).toHaveCount(0);
  // forming patterns are checked after the close
  await expect(stock("TCS")).toContainText("–/7");
  // confirmation filters: a stock shows when any of its patterns passes
  await pats.getByRole("button", { name: "⚙ Filters" }).click();
  await pats.getByRole("group", { name: "Min confirmations" }).getByRole("button", { name: "4+" }).click();
  await expect(pats.getByRole("button", { name: /⚙ Filters/ })).toContainText("1");
  await expect(stock("AAVAS")).toContainText("Bullish Engulfing");
  await expect(stock("AAVAS")).not.toContainText("Three Outside Up");
  await expect(stock("TCS")).toHaveCount(0);
  await expect(stock("SBIN")).toHaveCount(0);
  await pats.getByRole("button", { name: "Clear filters" }).click();
  await expect(stock("TCS")).toHaveCount(1);
  // ★ Top patterns only: the stock's own top pattern (AAVAS Bullish Engulfing)
  await pats.getByRole("button", { name: "★ Top patterns" }).click();
  await expect(stock("AAVAS")).toContainText("Bullish Engulfing");
  await expect(stock("AAVAS")).not.toContainText("Three Outside Up");
  await expect(stock("TCS")).toHaveCount(0);
  await pats.getByRole("button", { name: "Clear filters" }).click();
  await expect(stock("TCS")).toHaveCount(1);
  await pats.getByRole("button", { name: "⚙ Filters" }).click();
  await pats
    .getByRole("group", { name: "Pattern side" })
    .getByRole("button", { name: "Bearish" })
    .click();
  await expect(stock("SBIN")).toContainText("✓");
  await expect(stock("TCS")).toHaveCount(0);
  // the count and the link follow the filters (1 bearish of 3)
  const seeAll = pats.getByRole("link", { name: /See all candlestick patterns/ });
  await expect(seeAll).toHaveText("See all candlestick patterns (1) →");
  await expect(seeAll).toHaveAttribute("href", "/patterns?side=bear");

  const tools = page.getByRole("region", { name: "Products and tools" });
  await expect(
    tools.getByRole("link", { name: "Candle backtest" }),
  ).toHaveAttribute("href", "/backtest/patterns");
  await expect(
    page.getByRole("region", { name: "Your investments" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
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
