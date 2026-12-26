import { expect, type Locator, type Page } from "@playwright/test";
import { navigatePackagedPage } from "./packaged-page-navigation";

const dragTab = async (page: Page, tab: Locator, target: Locator, region: "main" | "side") => {
  await target.click({ trial: true });
  await tab.click({ trial: true });
  const start = (await tab.boundingBox())!;
  const end = (await target.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 10, start.y + start.height / 2, { steps: 3 });
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 10 });
  await expect(page.locator(`[data-workbench-tab-drop="${region}"][data-drop-active]:visible`).first()).toBeVisible();
  await page.mouse.up();
};

export const verifyRetainedTerminalDrop = async (page: Page, terminal: Locator, tabbedUrl: string) => {
  const previous = page.url();
  await navigatePackagedPage(page, tabbedUrl);
  await expect(
    page.locator('[data-workbench-tab-tray="main"]').getByRole("tab", { name: "Files", exact: true }),
  ).toBeVisible();
  await dragTab(page, terminal, page.locator('[data-workbench-panel="main"]'), "main");
  await expect(
    page.locator('[data-workbench-panel="main"]').getByRole("textbox", { name: "Terminal input" }),
  ).toBeVisible();
  await expect(terminal).toHaveAttribute("aria-selected", "true");
  const input = page.getByRole("textbox", { name: "Terminal input" }).filter({ visible: true });
  await input.pressSequentially('printf "__main_%s__\\n" "$PSTDIO_NAVIGATION_STATE"');
  await input.press("Enter");
  await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__main_retained__");
  const showSide = page.getByRole("button", { name: "Show Side Panel", exact: true });
  if (await showSide.isVisible()) await showSide.click();
  await dragTab(page, terminal, page.locator('[data-workbench-panel="side"]:visible'), "side");
  await page.goBack();
  await expect(page).toHaveURL(previous);
};

export const verifyTabDropPinning = async (page: Page, preview: Locator) => {
  const side = page.locator('[data-workbench-panel-header="side"]');
  await side.getByRole("button", { name: "Add panel" }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  await side.getByRole("tab", { name: /terminal/i }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Main", exact: true }).click();
  const mainTabs = page.locator('[data-workbench-tab-tray="main"]').getByRole("tab");
  const terminal = mainTabs.filter({ hasText: /terminal/i });
  await expect(terminal).toHaveCount(1);
  await terminal.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Unpin tab", exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  const original = await terminal.textContent();
  await expect(preview).toHaveCSS("font-style", "italic");
  await dragTab(page, preview, terminal, "main");
  const moved = mainTabs.filter({ hasText: "Packaged session actions" });
  await expect(moved).toHaveCount(1);
  await expect(terminal).toHaveText(original!);
  await expect(terminal).toHaveCSS("font-style", "italic");
  await expect(moved).toHaveCSS("font-style", "normal");
  await moved.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Unpin tab", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  const showSide = page.getByRole("button", { name: "Show Side Panel", exact: true });
  if (await showSide.isVisible()) await showSide.click();
  await dragTab(page, moved, page.locator('[data-workbench-panel="side"]:visible'), "side");
  await expect(preview).toBeVisible();
  await preview.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Unpin tab", exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await terminal.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
};
