import { expect, type Locator, type Page } from "@playwright/test";
import { navigatePackagedPage } from "./packaged-page-navigation";

/** A session tab becomes the page in Main, and goes back to Side with its conversation. */
export const verifyPageSessionTab = async (page: Page, sideTab: Locator) => {
  const workspaceUrl = page.url();
  const files = page.locator('[data-workbench-panel="main"]').getByRole("tab", { name: "Files", exact: true });
  await expect(files).toBeVisible();
  await sideTab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Main", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Packaged created session");
  await expect(files).toHaveCount(0);
  await expect(sideTab).toHaveCount(0);
  await page.locator("[data-view-location]:visible").click();
  await page.getByRole("menuitem", { name: "Move to Side", exact: true }).click();
  await expect(sideTab).toBeVisible();
  await navigatePackagedPage(page, workspaceUrl);
  await expect(files).toBeVisible();
  await expect(sideTab).toBeVisible();
};
