import { expect, type Locator, type Page } from "@playwright/test";
import { navigatePackagedPage } from "./packaged-page-navigation";
import { verifyTabDropPinning } from "./packaged-tab-drop-pinning";

type Navigate = () => Promise<unknown>;
const tabAction = async (page: Page, tab: Locator, name: string) => {
  await tab.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name, exact: true }).click();
};

export const verifyClosedSidePreference = async (page: Page, preview: Locator, leave: Navigate, reopen: Navigate) => {
  const side = page.locator('[data-workbench-panel="side"]:visible');
  const revealPlacedPreview = async () => {
    await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
    await expect(preview).toBeVisible();
    await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
  };
  const reset = async () => {
    const showSide = page.getByRole("button", { name: "Show Side Panel", exact: true });
    if (await showSide.isVisible()) await showSide.click();
    await page.locator('[data-workbench-panel-header="side"]').getByRole("button", { name: "Add panel" }).click();
    await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
    const sideTab = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { name: /Terminal/i });
    await tabAction(page, sideTab, "Reset layout");
    await expect(sideTab).toHaveCount(0);
    await leave();
    await reopen();
    await expect(preview).toBeVisible();
  };
  await expect(side).toHaveCount(0);
  const workspaceUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(workspaceUrl);
  const main = page.locator('[data-workbench-tab-tray="main"]');
  await expect(main.getByRole("tab", { name: "Files", exact: true })).toBeVisible();
  await expect(main.getByRole("tab", { name: "Changes", exact: true })).toBeVisible();
  await expect(side).toHaveCount(0);
  await revealPlacedPreview();
  await reset();
  await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
  await leave();
  await reopen();
  await expect(side).toHaveCount(0);
  await revealPlacedPreview();
  await reset();
  await verifyTabDropPinning(page, preview);
};

export const verifyGlobalSideState = async (page: Page, terminalTab: Locator, reopen: Navigate, leave: Navigate) => {
  await reopen();
  await expect(terminalTab).toBeVisible();
  await leave();
  // Use two pages without automatic related openings to check the mode-wide visibility.
  const listUrl = page.url();
  const home = new URL(listUrl);
  home.pathname = `/projects/${home.pathname.split("/")[2]}/extensions/pstdio.home/home`;
  home.search = "";
  await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
  await navigatePackagedPage(page, home.href);
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Home");
  await expect(page.locator('[data-workbench-panel="side"]:visible')).toHaveCount(0);
  await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
  await expect(terminalTab).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(listUrl);
  await expect(terminalTab).toBeVisible();
};
