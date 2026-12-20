import { expect, type Page } from "@playwright/test";

export const verifyPackagedPanelMenuTabs = async (page: Page, origin: string, projectId: string) => {
  await page.goto(`${origin}/projects/${projectId}/extensions/test.menu/menu`);
  const header = page.locator('[data-workbench-panel-header="main"]');
  const tray = page.locator('[data-workbench-tab-tray="main"]');
  const subheader = page.locator('[data-workbench-content-header="main"]:visible');
  const attachedMenu = page.getByRole("region", { name: "Main left menu", exact: true });
  await subheader.getByRole("button", { name: "Open Main left menu", exact: true }).click();
  await expect(attachedMenu).toBeVisible();
  await expect(header).toBeVisible();
  await page.getByRole("separator", { name: "Resize Attached menu", exact: true }).dblclick();
  const tab = tray.getByRole("tab", { name: "Menu content", exact: true });
  await expect(tab).toBeVisible();
  await expect(tray.getByRole("tab")).toHaveCount(1);
  await expect(tab.getByRole("button", { name: "Close Menu content", exact: true })).toBeVisible();
  await expect(header.getByRole("button", { name: "Open Main left menu", exact: true })).toHaveCount(0);
  await subheader.getByRole("button", { name: "Open Main left menu", exact: true }).click();
  await expect(attachedMenu).toBeVisible();
  await expect(header).toBeVisible();
  await page.setViewportSize({ width: 500, height: 720 });
  await expect(tab).toBeVisible();
  await expect(subheader.getByRole("button", { name: "Open Main left menu", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
};
