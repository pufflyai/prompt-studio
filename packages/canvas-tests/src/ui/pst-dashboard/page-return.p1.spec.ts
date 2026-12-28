import { expect, test } from "@playwright/test";

// Critical: returning from a tabbed page must not split Main between duplicate page views.
test("returning from Canvas keeps one Home view before and after its retention expires", async ({ page }) => {
  await page.clock.install();
  await page.goto("/compiled/scripts/workbench-browser-fixtures.html?fixture=page-return");
  const main = page.locator('[data-workbench-panel="main"]');
  const draft = main.getByRole("textbox", { name: "Home draft" });
  await draft.fill("Keep my Home state");
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  await expect(main.getByText("Canvas content", { exact: true })).toBeVisible();
  await expect(draft).toBeHidden();
  // Navigating away leaves the standalone page open, even beyond the closed-view timeout.
  await page.clock.fastForward(31 * 60_000);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(main.locator('[data-workbench-view="home"]')).toHaveCount(1);
  await expect(draft).toHaveValue("Keep my Home state");
  await expect(main.locator("[data-workbench-instance]:visible")).toHaveCount(1);
  await page.getByRole("button", { name: "Leave and release Home" }).click();
  await expect(main.getByText("Canvas content", { exact: true })).toBeVisible();
  await expect(main.locator('[data-workbench-view="home"]')).toHaveCount(1);
  await page.clock.fastForward(31 * 60_000);
  await expect(main.locator('[data-workbench-view="home"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(main.locator('[data-workbench-view="home"]')).toHaveCount(1);
  await expect(draft).toHaveValue("");
  await expect(main.locator("[data-workbench-instance]:visible")).toHaveCount(1);
});
