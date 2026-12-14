import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("pattern lab: type a stock, every candle pattern, 4 ways to trade, trade taken or not, win rate", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/backtest");
  await page.getByRole("link", { name: /Pattern Lab|Candlestick/ }).first().click();
  await expect(page.getByRole("heading", { name: "Candlestick pattern backtest" })).toBeVisible();
  await expect(page.getByTestId("rule")).toContainText("Stop-loss just under the pattern's low");
  // the 4 approaches side by side, B1 (the Telegram one) picked
  const ways = page.getByRole("region", { name: "Ways to trade" });
  await expect(ways.getByRole("button")).toHaveCount(4);
  await expect(page.getByTestId("approach-B1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("approach-B1")).toContainText("Telegram alerts");
  await expect(page.getByTestId("approach-A2")).toContainText("per trade");
  await expect(page.getByText("Just formed on RELIANCE:")).toBeVisible();
  // the stock's own top patterns (weekly job, whole history, B1 after charges)
  const topCard = page.getByRole("region", { name: "Top patterns for RELIANCE" });
  await expect(topCard.getByRole("button", { name: /★1 .*Hammer/ })).toContainText("+3.90%");
  await expect(topCard).toContainText("14 trades");
  await expect(topCard).not.toContainText("Doji Star");

  const lib = page.getByRole("complementary", { name: "Pattern library" });
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("5× seen");
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("75% win");
  await expect(page.getByLabel("Pattern chart")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What worked on RELIANCE" })).toBeVisible();

  await lib.getByRole("button", { name: /Hammer/ }).click();
  const card = page.getByRole("region", { name: "Hammer on RELIANCE" });
  await expect(card.getByLabel("Win rate 75%")).toBeVisible();
  await expect(card.getByText("3 win · 1 loss")).toBeVisible();
  await expect(card.getByText("4 up · 1 down")).toBeVisible();
  const table = page.getByRole("region", { name: "Every appearance" });
  const wide = (page.viewportSize()?.width ?? 0) >= 640;
  // a table on wider screens, one card per appearance on a phone (6 hammers either way)
  const items = wide ? table.getByRole("row").filter({ hasNot: page.getByRole("columnheader") }) : table.getByRole("list", { name: "Appearances" }).getByRole("listitem");
  await expect(items).toHaveCount(6);
  await expect(items.nth(0)).toContainText("Not taken");
  await expect(items.nth(0)).toContainText("no swing above");
  await items.nth(1).click();
  await expect(page.getByTestId("picked")).toContainText("SL ₹");
  await expect(page.getByTestId("picked")).toContainText("Target hit");
  // the picked appearance's 7 confirmations sit under the chart too
  await expect(page.getByTestId("picked-checks")).toContainText("Strong · 5/7");
  await expect(page.getByTestId("picked-checks")).toContainText("Volume 2× avg");

  // each appearance shows its confirmations; a minimum recomputes the win rate
  await expect(items.nth(0)).toContainText("1/7");
  await page.getByRole("group", { name: "Min confirmations" }).getByRole("button", { name: "4+" }).click();
  await expect(items).toHaveCount(3);
  await expect(card.getByText("2 win · 1 loss")).toBeVisible();
  await expect(card.getByLabel("Win rate 67%")).toBeVisible();
  await expect(page.getByTestId("rule")).toContainText("at least 4 of 7 confirmations");
  await page.getByRole("group", { name: "Min confirmations" }).getByRole("button", { name: "Any" }).click();
  await expect(items).toHaveCount(6);

  // another approach: its own trades and record, kept in the URL
  await page.getByTestId("approach-A2").click();
  await expect(page.getByTestId("approach-A2")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/approach=A2/);
  await expect(ways).toContainText("Open + Trailing:");

  await page.getByRole("button", { name: "15Y" }).click();
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { years: number }).years === 15)).toBe(true);
  await lib.getByRole("button", { name: "Bearish" }).click();
  await expect(lib.getByRole("button", { name: /Evening Star/ })).toBeVisible();
  await expect(lib.getByRole("button", { name: /Hammer/ })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("patterns page: which stock has which pattern, filter by pattern; board badges; pro chart marks", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/patterns");
  await expect(page.getByRole("heading", { name: "Candlestick patterns" })).toBeVisible();
  const stocks = page.getByRole("region", { name: "Stocks with patterns" });
  const items = stocks.getByRole("list", { name: "Stocks" }).getByRole("listitem");
  await expect(items).toHaveCount(4); // AAVAS has two patterns, one row
  await expect(items.first()).toContainText("AAVAS");
  await expect(items.first()).toContainText("↗");
  await expect(items.first()).toContainText("★1"); // AAVAS's top pattern formed: first in the list
  await page.getByRole("group", { name: "Pattern state" }).getByRole("button", { name: "Forming" }).click();
  await expect(items).toHaveCount(2);
  await page.getByRole("group", { name: "Pattern state" }).getByRole("button", { name: "All" }).click();
  const lib = page.getByRole("region", { name: "All patterns" });
  await expect(lib.getByRole("button", { name: /Hammer/ })).toContainText("1 stock now");
  await lib.getByRole("button", { name: /Evening Star/ }).click();
  await expect(items).toHaveCount(1);
  await expect(stocks.getByRole("link", { name: "SBIN: all patterns in the Pattern Lab" })).toHaveAttribute("href", "/backtest/patterns?symbol=SBIN");
  const sbin = stocks.getByRole("link", { name: "SBIN Evening Star in the Pattern Lab" });
  await expect(sbin).toHaveAttribute("href", "/backtest/patterns?symbol=SBIN&pattern=evening_star");
  await sbin.click();
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { symbol: string }).symbol === "SBIN")).toBe(true);

  await page.goto("/board");
  await expect(page.getByText("🕯 Hammer (triggered)")).toBeVisible();

  // after the close: in market hours the live price adds today's candle and the marks move left
  const evening = new Date(`${new Date(Date.now() + 19800_000).toISOString().slice(0, 10)}T20:00:00+05:30`);
  await page.clock.setFixedTime(evening);
  await page.goto("/stock/RELIANCE?chart=pro");
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  const toggle = pro.getByRole("button", { name: /🕯 Patterns/ });
  await expect(toggle).toHaveAttribute("aria-pressed", "false"); // off until chosen
  await toggle.click();
  const menu = pro.getByRole("menu", { name: "Show candlestick patterns" });
  await expect(menu.getByRole("menuitemradio")).toHaveText([/^Off/, "All", "Bullish", "Bearish", "Neutral"]);
  await menu.getByRole("menuitemradio", { name: "All" }).click();
  await expect(toggle).toHaveText("🕯 Patterns · All");
  await expect.poll(() => calls.some((c) => c.url().includes("/api/patterns/marks?symbol=RELIANCE"))).toBe(true);

  // click along the price area until a marked candle opens its card
  const area = pro.locator("canvas").first();
  const box = (await area.boundingBox())!;
  const card = pro.getByTestId("pattern-card");
  for (let x = box.width - 70; x > box.width * 0.4 && !(await card.isVisible()); x -= 3) {
    await area.click({ position: { x, y: box.height / 2 }, force: true });
  }
  await expect(card).toContainText("Hammer");
  await expect(card).toContainText("Entry ₹1400.00 · Stop-loss ₹1288.00 · Target ₹1512.00");
  await expect(card).toContainText("Target hit on");
  await expect(card).toContainText("Next 10 days: ▲ +3.10%");
  await expect(card.getByRole("link", { name: "Open in Pattern Lab →" })).toHaveAttribute("href", "/backtest/patterns?symbol=RELIANCE&pattern=hammer");
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();

  // the choice is remembered
  await page.reload();
  await expect(page.getByRole("dialog", { name: /advanced chart/ }).getByRole("button", { name: /🕯 Patterns/ })).toHaveText("🕯 Patterns · All", { timeout: 20_000 });
});

test("patterns page keeps the home filters; the Lab follows the stock picked each time", async ({ page }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/patterns?side=bear");
  const stocks = page.getByRole("region", { name: "Stocks with patterns" });
  await expect(page.getByRole("group", { name: "Pattern side" }).getByRole("button", { name: "Bearish" })).toHaveAttribute("aria-pressed", "true");
  const items = stocks.getByRole("list", { name: "Stocks" }).getByRole("listitem");
  await expect(items).toHaveCount(1);
  await page.getByRole("group", { name: "Pattern side" }).getByRole("button", { name: "All" }).click();
  await expect(page).toHaveURL(/\/patterns$/); // the filter lives in the URL, so Back keeps it

  // open one stock, come back, open another: the Lab must show the second one
  await stocks.getByRole("link", { name: "SBIN: all patterns in the Pattern Lab" }).click({ position: { x: 12, y: 12 } }); // the card's corner, off the pattern links
  await expect(page.getByText("SBIN · State Bank of India")).toBeVisible();
  await page.goBack();
  await stocks.getByRole("link", { name: "TCS Hammer in the Pattern Lab" }).click();
  await expect(page.getByText(/^TCS · /)).toBeVisible();
  await expect(page).toHaveURL(/symbol=TCS&pattern=hammer/);
  await expect.poll(() => calls.some((c) => c.url().endsWith("/api/patterns/backtest") && (c.postDataJSON() as { symbol: string }).symbol === "TCS")).toBe(true);
});

test("pattern lab: a too-close target says why, columns split, phone shows cards", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/backtest/patterns?symbol=RELIANCE&pattern=hammer");
  await page.setViewportSize({ width: 1280, height: 900 });
  const table = page.getByRole("region", { name: "Every appearance" });
  await expect(table.getByRole("columnheader", { name: "Entry" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Target" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Pattern" })).toHaveCount(0); // one pattern focused
  await expect(table.getByRole("table").getByText("target too close (1.2R, min 1.5R)")).toBeVisible();
  // every column fits: the table does not scroll sideways on a laptop screen
  const sideways = await table.locator("table").evaluate((t) => t.scrollWidth - (t.parentElement?.clientWidth ?? 0));
  expect(sideways).toBeLessThanOrEqual(1);
  await expect(page.getByText("Type a stock: see every candle pattern")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("list", { name: "Appearances" })).toBeVisible();
  await expect(table.getByRole("table")).toBeHidden();
  await expect(table.getByRole("list", { name: "Appearances" }).getByText("Not taken · target too close (1.2R, min 1.5R)")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("patterns list: stock list dropdown, mixed badge, watchlist note, choice remembered", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/patterns");
  const stocks = page.getByRole("region", { name: "Stocks with patterns" });
  const items = stocks.getByRole("list", { name: "Stocks" }).getByRole("listitem");
  const list = page.getByRole("combobox", { name: "Stock list" });
  await expect(list).toHaveValue("n500");
  await list.selectOption("mid");
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("AAVAS");
  await expect(page).toHaveURL(/list=mid/);
  await list.selectOption("wl");
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("TCS");
  await expect(stocks.getByText("2 watchlist stocks are outside the Nifty 500 and not scanned.")).toBeVisible();
  await page.goto("/patterns");
  await expect(list).toHaveValue("wl");
});

test("patterns list: today's patterns and weekly-candle patterns, kept in the URL", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/patterns");
  const items = page.getByRole("region", { name: "Stocks with patterns" }).getByRole("list", { name: "Stocks" }).getByRole("listitem");
  const when = page.getByRole("group", { name: "When the pattern formed" });
  await expect(items).toHaveCount(4); // daily candles only
  await when.getByRole("button", { name: "Today" }).click();
  await expect(items).toHaveCount(2); // TCS and INFY formed on the newest session
  await expect(page).toHaveURL(/when=today/);
  await when.getByRole("button", { name: "Weekly" }).click();
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("ITC");
  await expect(items.first()).toContainText("Wk 23 Nov");
  await expect(items.first()).toContainText("Weekly candles");
  await page.goto("/patterns?when=weekly");
  await expect(when.getByRole("button", { name: "Weekly" })).toHaveAttribute("aria-pressed", "true");
  await expect(items).toHaveCount(1);
});

test("patterns page cards: status, more patterns, the 7 checks, filters", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/patterns");
  const pats = page.getByRole("region", { name: "Stocks with patterns" });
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
  await page.getByRole("button", { name: "Confirmed: what it means" }).click();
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
  await page.getByRole("button", { name: "⚙ Filters" }).click();
  await page.getByRole("group", { name: "Min confirmations" }).getByRole("button", { name: "4+" }).click();
  await expect(page.getByRole("button", { name: /⚙ Filters/ })).toContainText("1");
  await expect(stock("AAVAS")).toContainText("Bullish Engulfing");
  await expect(stock("AAVAS")).not.toContainText("Three Outside Up");
  await expect(stock("TCS")).toHaveCount(0);
  await expect(stock("SBIN")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(stock("TCS")).toHaveCount(1);
  // ★ Top patterns only: the stock's own top pattern (AAVAS Bullish Engulfing)
  await page.getByRole("button", { name: "★ Top patterns" }).click();
  await expect(stock("AAVAS")).toContainText("Bullish Engulfing");
  await expect(stock("AAVAS")).not.toContainText("Three Outside Up");
  await expect(stock("TCS")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(stock("TCS")).toHaveCount(1);
  await page.getByRole("group", { name: "Pattern side" }).getByRole("button", { name: "Bearish" }).click();
  await expect(stock("SBIN")).toContainText("✓");
  await expect(stock("TCS")).toHaveCount(0);
});
