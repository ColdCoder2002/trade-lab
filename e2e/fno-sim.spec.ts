import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("F&O simulator: pick a past day, play the clock, chain and chart follow", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "desktop layout; the phone has its own test below");
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno");
  await page.getByRole("link", { name: "Sim", exact: true }).click();
  await expect(page).toHaveURL(/\/fno\/sim$/);

  const picker = page.getByTestId("sim-picker");
  await expect(picker).toContainText("Market simulator");
  await page.getByLabel("Day", { exact: true }).fill("2026-01-04"); // a Sunday
  await expect(picker).toContainText("No session stored that day");
  await expect(
    picker.getByRole("button", { name: "Start at 09:15" }),
  ).toBeDisabled();
  await page.getByLabel("Day", { exact: true }).fill("2026-01-05");
  await expect(picker).toContainText("Estimated option prices");
  await picker.getByRole("button", { name: "Start at 09:15" }).click();

  const bar = page.getByTestId("sim-bar");
  await expect(bar).toContainText("SIM");
  await expect(bar).toContainText("05 Jan 2026");
  await expect(bar).toContainText("Estimated premiums");
  const clock = page.getByTestId("sim-clock");
  await expect(clock).toHaveText("09:15:00");
  await expect(
    page.getByTestId("nifty-chart").filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByTestId("fno-strip").filter({ visible: true }),
  ).toContainText("NIFTY 50");

  // jump forward, then play at 60x: the clock runs
  await page.getByLabel("Jump to time").fill("10:30");
  await page.getByRole("button", { name: "Jump" }).click();
  await expect(clock).toHaveText("10:30:00");
  await bar.getByRole("button", { name: "60x" }).click();
  await bar.getByRole("button", { name: "Play" }).click();
  await expect(clock).not.toHaveText("10:30:00");
  await bar.getByRole("button", { name: "Pause" }).click();
  // the clock never goes back
  await page.getByLabel("Jump to time").fill("09:30");
  await expect(page.getByRole("button", { name: "Jump" })).toBeDisabled();

  // change day from the bar: a dialog with the day form; starting resets the clock
  await bar.getByRole("button", { name: /Change day/ }).click();
  const dialog = page.getByRole("dialog", { name: "Change day" });
  await dialog.getByLabel("Day", { exact: true }).fill("2026-01-04");
  await expect(dialog).toContainText("No session stored that day");
  await dialog.getByLabel("Day", { exact: true }).fill("2026-01-05");
  await dialog.getByRole("button", { name: "Start at 09:15" }).click();
  await expect(dialog).toBeHidden();
  await expect(clock).toHaveText("09:15:00");
  expect(crashes).toEqual([]);
});

test("F&O simulator on the phone: slim bar, options sheet, phone screens", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone layout");
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await mockApi(page, { user: OWNER });
  await page.goto("/fno");
  await page
    .getByRole("navigation", { name: "F&O sections" })
    .getByRole("link", { name: "Sim", exact: true })
    .click();
  await expect(page).toHaveURL(/\/fno\/sim$/);

  const picker = page.getByTestId("sim-picker");
  await page.getByLabel("Day", { exact: true }).fill("2026-01-05");
  await picker.getByRole("button", { name: "Start at 09:15" }).click();

  const bar = page.getByTestId("sim-bar");
  await expect(bar).toContainText("SIM");
  const clock = page.getByTestId("sim-clock");
  await expect(clock).toHaveText("09:15:00");
  const home = page.getByTestId("phone-home").filter({ visible: true });
  await expect(home).toContainText("NIFTY 50");
  await expect(
    home.getByRole("link", { name: "Live", exact: true }),
  ).toBeVisible();

  // jump from the options sheet
  await bar.getByRole("button", { name: "Simulator options" }).click();
  const sheet = page.getByRole("dialog", { name: "Simulator" });
  await expect(sheet).toContainText("Change day");
  await sheet.getByLabel("Jump to time").fill("10:30");
  await sheet.getByRole("button", { name: "Jump" }).click();
  await expect(clock).toHaveText("10:30:00");

  // the speed button cycles 5x -> 20x -> 60x, then play runs the clock
  await bar.getByRole("button", { name: /^Speed 5x/ }).click();
  await bar.getByRole("button", { name: /^Speed 20x/ }).click();
  await expect(bar.getByRole("button", { name: /^Speed 60x/ })).toBeVisible();
  await bar.getByRole("button", { name: "Play" }).click();
  await expect(clock).not.toHaveText("10:30:00");
  await bar.getByRole("button", { name: "Pause" }).click();

  // the phone screens work inside the simulator, the bar stays on top
  await home.getByRole("button", { name: /NIFTY 50/ }).click();
  await expect(page).toHaveURL(/\/fno\/sim\?v=nifty$/);
  await expect(
    page.getByTestId("phone-nifty").filter({ visible: true }),
  ).toBeVisible();
  await expect(bar).toBeVisible();
  expect(crashes).toEqual([]);
});
