import { expect, test } from "@playwright/test";

// Critical: the production build must expose older history and refresh an already visible collection.
test("compiled trees project accepted roots, pages and subsequent row changes", async ({ page }) => {
  await page.goto("/compiled/scripts/workbench-browser-fixtures.html?fixture=tree-compiled-projection");
  await page.getByRole("button", { name: "Accept history", exact: true }).click();
  const first = page.getByRole("option", { name: "Account running", exact: true });
  await expect(first).toBeVisible();
  await first.press("End");
  await expect(page.locator('[data-tree-list-row="continuation"]')).toBeAttached();
  await page.getByRole("button", { name: "Finish page", exact: true }).click();
  await expect(page.getByRole("option", { name: "Older session", exact: true })).toBeAttached();
  await page.getByRole("button", { name: "Toggle account", exact: true }).click();
  await page.locator("[data-scope=scroll-area][data-part=viewport]").evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(page.getByRole("option", { name: "Account paused", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Toggle account", exact: true }).click();
  await expect(first).toBeVisible();
});
