import { expect, type Page } from "@playwright/test";

export const sessionListPath = (projectId: string) =>
  `/projects/${projectId}/extensions/pstdio.session-browser/conversations`;

export const isSessionList = (url: URL) => url.pathname.endsWith("/extensions/pstdio.session-browser/conversations");

/** The Sessions page lists conversations in Main. Opening one replaces the list. */
export const openSessionList = async (page: Page) => {
  await page
    .locator('[data-workbench-region="sidenav"]')
    .getByRole("option", { name: "Sessions", exact: true })
    .click();
  await expect(page).toHaveURL(isSessionList);
};

export const sessionRow = (page: Page, title: string) =>
  page.locator('[data-workbench-region="main"]').getByRole("option", { name: title, exact: true });
