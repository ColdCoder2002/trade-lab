import { expect, test } from "@playwright/test";

import { mockApi } from "./mock-api";

test("desktop nav marks the current page", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop only");
  await mockApi(page);
  await page.goto("/");
  const nav = page.getByRole("navigation");
  await expect(nav.getByRole("link", { name: "Markets" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Sectors" }).click();
  await expect(page).toHaveURL(/\/sectors$/);
  await expect(nav.getByRole("link", { name: "Sectors" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Login required")).toBeVisible();
});

test("mobile menu opens, navigates and closes", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await mockApi(page);
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Open menu" });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.getByRole("link", { name: "Sectors" }).click();
  await expect(page).toHaveURL(/\/sectors$/);
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  await expect(page.locator("#mobile-menu")).toHaveCount(0);
  await expect(page.getByText("Login required")).toBeVisible();
});

test("market pill shows open or closed", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByTitle(/NSE cash market is (open|closed)/)).toContainText(/Open|Closed/);
});
