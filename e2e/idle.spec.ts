import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

// Wednesday 9 Dec 2026, 10:30 IST: market open
const MARKET_OPEN = new Date("2026-12-09T05:00:00Z");

test("live polling pauses after 2 idle minutes and resumes on a tap", async ({
  page,
}) => {
  await page.clock.install({ time: MARKET_OPEN });
  const calls = await mockApi(page, { user: OWNER });
  await page.goto("/fno");
  await expect(
    page.getByTestId("fno-strip").or(page.getByTestId("phone-chain")),
  ).toBeVisible();

  const live = () =>
    calls.filter((r) => r.url().includes("/api/fno/live")).length;
  const banner = page.getByTestId("idle-banner");
  await expect(banner).toHaveCount(0);

  await page.clock.runFor(2 * 60_000 + 15_000);
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText("Live prices paused · tap to resume");

  // nothing is asked while paused
  const before = live();
  await page.clock.runFor(30_000);
  expect(live()).toBe(before);

  await banner.dispatchEvent("click"); // the fake clock stalls the "stable" check of a real click
  await expect(banner).toHaveCount(0);
  await page.clock.runFor(5_000);
  await expect.poll(live).toBeGreaterThan(before);
});
