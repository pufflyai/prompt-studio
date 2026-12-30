import { expect, type Page } from "@playwright/test";

export const desktopProject = (page: Page, name: string) =>
  page.locator("[data-window-title-bar]").getByRole("button", { name, exact: true });

export const switchDesktopProject = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "Switch project", exact: true }).click();
  await page.getByRole("dialog").getByText(name, { exact: true }).click();
  await expect(page.getByRole("dialog").getByText(name, { exact: true })).toBeHidden();
};
