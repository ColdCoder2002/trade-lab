import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

// Any PC / laptop: nothing cut on the right, the page itself does not scroll (its columns do).
const SCREENS = [
  [1280, 650],
  [1366, 768],
  [1536, 730],
  [1920, 1080],
] as const;
const PAGES = ["/fno", "/fno/sim", "/fno/strategies", "/fno/calls", "/fno/paper", "/fno/journal"];

for (const path of PAGES)
  test(`F&O ${path} fits any PC screen`, async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop sizes");
    await mockApi(page, { user: OWNER });
    for (const [width, height] of SCREENS) {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const [sw, sh] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
      expect(sw, `${path} width at ${width}x${height}`).toBeLessThanOrEqual(width);
      expect(sh, `${path} height at ${width}x${height}`).toBeLessThanOrEqual(height);
    }
  });
