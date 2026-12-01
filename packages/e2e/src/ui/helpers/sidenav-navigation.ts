import { expect, type Locator, type Page } from "@playwright/test";
import { revealTreeEntry } from "../../helpers/tree-entry";

const option = (sidenav: Locator, label: string) =>
  sidenav.getByRole("option", { name: new RegExp(`^${label}(?:\\s|$)`) }).first();

export const getSidenavEntry = async (page: Page, label: string) => {
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const entry = option(sidenav, label);
  await revealTreeEntry(page, sidenav, entry);
  await expect(entry).toBeVisible();
  return entry;
};

export const leaveSidenavLevel = (page: Page) =>
  page
    .locator('[data-workbench-region="sidenav"]')
    .getByRole("button", { name: "Back to project", exact: true })
    .click();

export const openSidenavPanelMenu = (page: Page) =>
  page.locator('[data-workbench-panel-drag="sidenav"]').press("Shift+F10");

export const showSidenavEntry = async (page: Page, label: string) => {
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  await expect(option(sidenav, "Search")).toBeVisible();
  if (await revealTreeEntry(page, sidenav, option(sidenav, label))) return getSidenavEntry(page, label);
  await openSidenavPanelMenu(page);
  const visibility = page.getByRole("menuitem", { name: "Hide/show items", exact: true });
  await expect(visibility).toBeVisible();
  await visibility.click();
  const dialog = page.getByRole("dialog", { name: "Hide/show items" });
  const show = dialog.getByRole("button", { name: `Show ${label}`, exact: true });
  const hide = dialog.getByRole("button", { name: `Hide ${label}`, exact: true });
  // The core Search row is ready before extension navigation. Wait for the
  // contribution before deciding whether its item needs to be shown.
  await expect(show.or(hide)).toBeVisible();
  if (await show.isVisible()) await show.click();
  await page.keyboard.press("Escape");
  return getSidenavEntry(page, label);
};
