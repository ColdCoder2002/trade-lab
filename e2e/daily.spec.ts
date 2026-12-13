import { expect, test } from "@playwright/test";

import { mockApi, OWNER } from "./mock-api";

test("daily: read posts, write one, edit and delete only your own", async ({ page }) => {
  await mockApi(page, { user: OWNER });
  await page.goto("/daily");
  await expect(page.getByRole("heading", { name: "The TradeLab Daily" })).toBeVisible();
  await expect(page.getByRole("region", { name: "The day in numbers" })).toBeVisible();

  // the friend's post: readable, but no Edit or Delete
  const theirs = page.getByRole("article", { name: "Metals look ready" });
  await expect(theirs).toContainText("Friend");
  await expect(theirs.getByRole("button", { name: "Edit" })).toHaveCount(0);

  await page.getByRole("button", { name: "Write a post" }).click();
  const form = page.getByRole("form", { name: "Write a post" });
  await form.getByRole("button", { name: "Idea" }).click();
  await form.getByLabel("Title").fill("Banks carry the day");
  await form.getByLabel("Post").fill("HDFC Bank did most of it.\nWatch 26,200.");
  await form.getByRole("button", { name: "Publish" }).click();

  const mine = page.getByRole("article", { name: "Banks carry the day" });
  await expect(mine).toContainText("Idea");
  await expect(mine).toContainText("Watch 26,200.");
  await mine.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("form", { name: "Edit post" });
  await edit.getByLabel("Title").fill("Banks carry Nifty");
  await edit.getByRole("button", { name: "Save" }).click();
  const edited = page.getByRole("article", { name: "Banks carry Nifty" });
  await expect(edited).toContainText("edited");

  await edited.getByRole("button", { name: "Delete" }).click();
  await edited.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("article", { name: "Banks carry Nifty" })).toHaveCount(0);
  await expect(theirs).toBeVisible();
});
