import { expect, type Page } from "@playwright/test";

export const openProjectSettings = async (page: Page) => {
  // Settings appears before the project finishes populating its navigation and selecting Home.
  await expect(page.getByRole("option", { name: "Home", exact: true, selected: true })).toBeVisible();
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("region", { name: "Settings navigation" })).toBeVisible();
};
