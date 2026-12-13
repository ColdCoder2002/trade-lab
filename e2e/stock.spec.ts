import { expect, test } from "@playwright/test";

import { OWNER, mockApi } from "./mock-api";

test("slash key opens search", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard only");
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Nifty 50/ })).toBeVisible();
  await page.locator("body").press("/");
  await expect(page.getByLabel("Search query")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Search query")).toHaveCount(0);
});

test("search opens a stock page", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Nifty 50/ })).toBeVisible();
  await page.getByRole("button", { name: "Search stocks" }).click();
  const box = page.getByLabel("Search query");
  await expect(box).toBeFocused();
  await box.fill("reli");
  await expect(page.getByRole("option", { name: /RELIANCE/ })).toBeVisible();
  await box.press("Enter");
  // The URL changes once the new page's server payload arrives; allow for a busy test machine.
  await expect(page).toHaveURL(/\/stock\/RELIANCE$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Reliance Industries Ltd." })).toBeVisible();
});

test("stock page: ranges, live price, advanced chart", async ({ page, isMobile }) => {
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await expect(page.getByRole("heading", { name: "Reliance Industries Ltd." })).toBeVisible();
  await expect(page.getByText("52W high")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Nifty 50" })).toBeVisible();

  await page.getByRole("tab", { name: "1Y" }).click();
  await expect(page.getByRole("tab", { name: "1Y" })).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => calls.some((c) => c.url().includes("range=1y") && c.url().includes("interval=1d")))
    .toBe(true);

  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  await expect(pro).toBeVisible();
  // Each candle size loads its full history (no range buttons).
  await pro.getByRole("tab", { name: "1h" }).click();
  await expect
    .poll(() => calls.some((c) => c.url().includes("interval=1h") && c.url().includes("range=all")))
    .toBe(true);
  await pro.getByRole("tab", { name: "15m" }).click();
  await expect
    .poll(() => calls.some((c) => c.url().includes("interval=15m") && c.url().includes("range=6m")))
    .toBe(true);
  await pro.getByRole("tab", { name: "1D" }).click();
  await expect(pro.getByRole("button", { name: "6M" })).toHaveCount(0);
  await pro.getByRole("button", { name: "log" }).click();
  await expect(pro.getByRole("button", { name: "log" })).toHaveAttribute("aria-pressed", "true");
  // TradingView-style indicators: search, add, change settings, remove.
  await pro.getByRole("button", { name: /Indicators/ }).click();
  const picker = page.getByRole("dialog", { name: "Indicators" });
  await picker.getByRole("textbox", { name: "Search indicators" }).fill("RS");
  await picker.getByRole("option", { name: /Relative Strength Index/ }).click();
  await picker.getByRole("button", { name: "Close indicators" }).click();
  await expect(picker).toHaveCount(0);
  await expect(pro.getByText("RSI 14 SMA 14")).toBeVisible();
  await pro.getByRole("button", { name: "Settings RSI 14 SMA 14" }).click();
  const settings = page.getByRole("dialog", { name: "RSI settings" });
  await settings.getByLabel("Length", { exact: true }).fill("21");
  await settings.getByRole("tab", { name: "Style" }).click();
  await settings.getByRole("tab", { name: "Visibility" }).click();
  await settings.getByRole("button", { name: "Ok" }).click();
  await expect(pro.getByText("RSI 21 SMA 14")).toBeVisible();
  await pro.getByRole("button", { name: "Remove RSI 21 SMA 14" }).click();
  await expect(pro.getByText("RSI 21 SMA 14")).toHaveCount(0);

  // Draw a horizontal line from the drawing menu: it is saved for this user and symbol.
  if (isMobile) await pro.getByRole("button", { name: "Drawing tools" }).click();
  else await pro.getByRole("button", { name: "More trend line" }).click();
  await page.getByRole("button", { name: /Horizontal Line/ }).click();
  await expect(pro.getByText(/Horizontal Line: click to place/)).toBeVisible();
  const area = pro.locator(".cursor-crosshair");
  const box = await area.boundingBox();
  if (!box) throw new Error("no chart");
  const at = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.3 };
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(() => calls.some((c) => c.url().includes("/api/drawings/RELIANCE") && c.method() === "PUT"))
    .toBe(true);
  // The new drawing is selected: its toolbar can remove it, and undo brings it back.
  const bar = pro.getByRole("toolbar", { name: "Horizontal Line toolbar" });
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "Remove drawing" }).click();
  await expect(bar).toHaveCount(0);
  await pro.getByRole("button", { name: "Undo", exact: true }).click();
  await page.mouse.click(at.x + 30, at.y);
  await expect(pro.getByRole("toolbar", { name: "Horizontal Line toolbar" })).toBeVisible();

  // NSE data is not allowed in TradingView's embed widget, so we link out instead.
  if (!isMobile) {
    await expect(pro.getByRole("link", { name: /TradingView/ })).toHaveAttribute(
      "href",
      "https://www.tradingview.com/chart/?symbol=NSE%3ARELIANCE",
    );
  }

  // Esc first drops the selection (like TradingView), the next Esc closes the chart.
  await page.keyboard.press("Escape");
  await expect(pro.getByRole("toolbar", { name: "Horizontal Line toolbar" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(pro).toHaveCount(0);
});

test("star adds the stock to the watchlist", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/TCS");
  const star = page.getByRole("button", { name: "Add to watchlist" });
  await star.click();
  await expect(page.getByRole("button", { name: "In watchlist" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/watchlist");
  await expect(page.getByRole("main").getByRole("link", { name: /TCS/ })).toBeVisible();
});

test("watchlist page: add and remove", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/watchlist");
  await expect(page.getByText("No stocks yet")).toBeVisible();
  await page.getByLabel("Add symbol").fill("rel");
  await page.getByRole("button", { name: /RELIANCE.*Add/ }).click();
  await expect(page.getByRole("main").getByRole("link", { name: /RELIANCE/ })).toBeVisible();
  await page.getByRole("button", { name: "Remove RELIANCE" }).click();
  await expect(page.getByText("No stocks yet")).toBeVisible();
});

test("heatmap tiles link to stocks", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/index/NIFTY50");
  await page.getByRole("button", { name: "heatmap" }).click();
  const tile = page.getByRole("link", { name: "RELIANCE 2.10%" });
  await expect(tile).toBeVisible();
  await tile.scrollIntoViewIfNeeded();
  // The tooltip shows the hovered tile's stock, next to the pointer (not in a fixed corner).
  const box = await tile.boundingBox();
  if (!box) throw new Error("no tile");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = page.getByRole("tooltip");
  await expect(tip).toHaveAttribute("data-symbol", "RELIANCE");
  const tb = await tip.boundingBox();
  if (!tb) throw new Error("no tooltip");
  expect(Math.abs(tb.x - (box.x + box.width / 2)) < 260 && Math.abs(tb.y - (box.y + box.height / 2)) < 110).toBe(true);
  await tile.click();
  await expect(page).toHaveURL(/\/stock\/RELIANCE$/);
});

test("viewed stocks show up in the ticker tape", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/TCS");
  await expect(page.getByRole("heading", { name: /Tata Consultancy/ })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".ticker").getByText("TCS").first()).toBeAttached();
});

test("index page lists constituents", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/index/NIFTY50");
  await expect(page.getByText("Constituents")).toBeVisible();
  await expect(page.getByRole("link", { name: /RELIANCE/ }).first()).toBeVisible();
});

test("unknown symbol shows a friendly message", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/NOPE");
  await expect(page.getByText("Unknown symbol: NOPE")).toBeVisible();
});

test("stock page has no horizontal scroll", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await expect(page.getByText("52W high")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("chart terminal: layouts, watchlist panel and object tree", async ({ page, isMobile }) => {
  test.skip(isMobile, "side panels are for large screens");
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });

  // Four charts; the watchlist search loads TCS into the active (second) one.
  await pro.getByRole("button", { name: "Layout" }).click();
  await page.getByRole("menuitemradio", { name: "4 charts" }).click();
  await expect(pro.getByLabel(/^[A-Z0-9&_-]+ chart$/)).toHaveCount(4);
  await pro.getByLabel(/^[A-Z0-9&_-]+ chart$/).nth(1).click({ position: { x: 300, y: 200 } });
  // Wide screens open the watchlist panel by default.
  await expect(pro.getByLabel("Watchlist panel")).toBeVisible();
  await pro.getByLabel("Search symbol for this chart").fill("tcs");
  await pro.getByRole("button", { name: /^TCS/ }).click();
  await expect(pro.getByLabel("TCS chart")).toBeVisible();
  await expect(pro.getByLabel("RELIANCE chart")).toHaveCount(3);

  // Back to one chart; draw and manage it from the object tree.
  await pro.getByRole("button", { name: "Layout" }).click();
  await page.getByRole("menuitemradio", { name: "1 chart" }).click();
  await expect(pro.getByLabel(/^[A-Z0-9&_-]+ chart$/)).toHaveCount(1);
  await page.keyboard.press("Alt+KeyH");
  const box = (await pro.locator(".cursor-crosshair").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.3);
  await pro.getByRole("button", { name: "Objects" }).click();
  const tree = pro.getByLabel("Object tree");
  await expect(tree.getByText("1 drawing on this chart")).toBeVisible();
  await tree.getByRole("button", { name: "Remove Horizontal Line" }).click();
  await expect(tree.getByText("0 drawings on this chart")).toBeVisible();
});

test("chart symbol search changes the stock", async ({ page, isMobile }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  await pro.getByRole("button", { name: "Symbol search (RELIANCE)" }).click();
  const dlg = page.getByRole("dialog", { name: "Symbol search" });
  await dlg.getByLabel("Symbol", { exact: true }).fill("tcs");
  await dlg.getByRole("option", { name: /TCS/ }).click();
  await expect(pro.getByRole("button", { name: "Symbol search (TCS)" })).toBeVisible();
  await expect(pro.getByText("Tata Consultancy Services Ltd.")).toBeVisible();
  if (!isMobile) {
    // Typing on the chart opens the search with that letter.
    const cell = (await pro.getByLabel("TCS chart").boundingBox())!;
    await page.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2);
    await page.keyboard.press("r");
    await expect(dlg.getByLabel("Symbol", { exact: true })).toHaveValue("R");
    await expect(dlg.getByRole("option", { name: /RELIANCE/ })).toBeVisible(); // results first, then Enter
    await page.keyboard.press("Enter");
    await expect(pro.getByRole("button", { name: "Symbol search (RELIANCE)" })).toBeVisible();
  } else {
    await pro.getByRole("button", { name: "Open watchlist" }).click();
    await expect(pro.getByLabel("Watchlist panel")).toBeVisible();
  }
});

test("indicator legend collapses when many are added", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE");
  await page.getByRole("button", { name: "Open advanced chart" }).click();
  const pro = page.getByRole("dialog", { name: /advanced chart/ });
  await pro.getByRole("button", { name: /Indicators/ }).click();
  const picker = page.getByRole("dialog", { name: "Indicators" });
  await picker.getByRole("textbox", { name: "Search indicators" }).fill("exponential");
  for (let i = 0; i < 4; i++) await picker.getByRole("option", { name: /Moving Average Exponential/ }).click();
  await picker.getByRole("button", { name: "Close indicators" }).click();
  // Volume + 4 EMAs: 3 rows shown, the other 2 behind "+2".
  await expect(pro.getByTestId("study-legend")).toHaveCount(3);
  await pro.getByRole("button", { name: "Show 2 more indicators" }).click();
  await expect(pro.getByTestId("study-legend")).toHaveCount(5);
  await pro.getByRole("button", { name: "Hide indicator legend" }).click();
  await expect(pro.getByTestId("study-legend")).toHaveCount(0);
  await expect(pro.getByText("5 indicators")).toBeVisible();
  await pro.getByRole("button", { name: "Show indicator legend" }).click();
  await expect(pro.getByTestId("study-legend")).toHaveCount(3);
});

test("?chart=pro opens the advanced chart straight away", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/stock/RELIANCE?chart=pro");
  await expect(page.getByRole("dialog", { name: /advanced chart/ })).toBeVisible();
});
