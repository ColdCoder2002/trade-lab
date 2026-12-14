import { expect, test, type Page } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

const SHOTS = process.env.DEMO_SHOTS; // folder for demo screenshots, when set

function snapshot(product: "MIS" | "NRML") {
  const position = {
    token: "1010", symbol: "NIFTY15DEC2625900CE", opt: "CE", strike: "25900.00", expiry: "2026-12-15", lot_size: 65,
    product, qty: 65, avg: "100.50", ltp: "104.00", realized_today: "0", charges_today: "0",
    stop: "80.00", target: "130.00", trail: null, opened_ts: 1765185600,
  };
  return {
    day: "2026-12-08", is_today: true,
    wallet: { opening: "500000.00", cash: "493447.50", premium_held: "6532.50", margin_held: "0.00", blocked: "0.00", realized: "0.00", charges: "20.00", resets: 0 },
    today: { realized: "0", charges: "20", trades: 0, wins: 0, stops: 0 },
    positions: [position], orders: [], marks: [], market_open: true,
  };
}

async function setup(page: Page) {
  await mockApi(page, { user: OWNER });
  let product: "MIS" | "NRML" = "MIS";
  await page.route("**/api/fno/paper/sync", (r) => r.fulfill({ json: snapshot(product) }));
  await page.route("**/api/fno/paper/convert", (r) => {
    product = "NRML";
    return r.fulfill({ json: snapshot(product) });
  });
  await page.goto("/fno");
}

test("an intraday position is held overnight from its SL / target sheet", async ({ page, isMobile }) => {
  await setup(page);
  if (isMobile) {
    await page.getByTestId("position-card").getByRole("button", { name: /SL \/ Target/ }).click();
  } else {
    await page.getByTestId("paper-panel").getByRole("button", { name: "SL/T" }).click();
  }
  const hold = page.getByTestId("hold-overnight");
  await expect(hold).toContainText("Closes by itself at 3:15 PM");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hold-${isMobile ? "phone" : "pc"}-before.png` });

  await hold.getByRole("button", { name: "Hold overnight" }).click();
  const where = isMobile ? page.getByTestId("position-card") : page.getByTestId("paper-panel");
  await expect(where).toContainText("Overnight");
  await expect(page.getByTestId("hold-overnight")).toHaveCount(0); // nothing intraday left
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hold-${isMobile ? "phone" : "pc"}-after.png` });
});
