import { expect, type Page } from "@playwright/test";

export const verifyPackagedPanelMenus = async (page: Page, origin: string, projectId: string) => {
  await page.goto(`${origin}/projects/${projectId}/extensions/test.menu/menu`);
  const content = page.locator('[data-view-companions="main"]:visible');
  const attachedMenu = page.getByRole("region", { name: "Main left menu", exact: true });
  const open = content.getByRole("button", { name: "Open Main left menu", exact: true });
  await open.click();
  await expect(attachedMenu).toBeVisible();
  await page.getByRole("separator", { name: "Resize Attached menu", exact: true }).dblclick();
  await expect(attachedMenu).toBeHidden();
  await open.click();
  await expect(attachedMenu).toBeVisible();
  await page.setViewportSize({ width: 500, height: 720 });
  await expect(open).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
};
