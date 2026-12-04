import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import { disposePackagedApp, type PackagedApp } from "./packaged-app-helpers";
import { launchProject } from "./packaged-performance-helpers";
import { createPackagedProject, openPackagedProject } from "./packaged-project-helpers";

const openInNewWindow = async (app: PackagedApp, tab: Locator) => {
  const context = app.page.context();
  const existing = new Set(context.pages());
  await expect(tab).toBeVisible();
  await tab.press("Shift+F10");
  await app.page.getByRole("menuitem", { name: "Open in new window", exact: true }).click();
  const findWorkbench = () =>
    context.pages().find((page) => !existing.has(page) && URL.parse(page.url())?.origin === app.runtime.origin);
  await expect.poll(findWorkbench).toBeDefined();
  return findWorkbench()!;
};

test("opens only the requested panel tab and moves a project out of its source window", async () => {
  test.setTimeout(60_000);
  let app: PackagedApp | null = null;
  try {
    const first = await launchProject("First project", {
      extraExtension: {
        installName: "pstdio-terminal",
        source: dirname(fileURLToPath(import.meta.resolve("pstdio-terminal/package.json"))),
      },
    });
    app = first.app;
    const showBottom = app.page.getByRole("button", { name: "Show Bottom Panel", exact: true });
    if (await showBottom.isVisible()) await showBottom.click();
    const bottom = (page: Page) => page.locator('[data-workbench-panel="secondary"]');
    await bottom(app.page).getByRole("button", { name: "Open terminal", exact: true }).click();
    await expect(app.page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
    const terminalTab = bottom(app.page).getByRole("tab");
    const tabWindow = await openInNewWindow(app, terminalTab);
    await expect(tabWindow.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
    await expect(tabWindow.getByRole("tablist", { name: "Project tabs" })).toHaveCount(0);
    await expect(tabWindow.locator('iframe[title="Home"]')).toHaveCount(0);
    await expect(terminalTab).toHaveAttribute("aria-selected", "true");
    await tabWindow.bringToFront();
    await tabWindow.keyboard.press("Alt+Shift+K");
    await expect(tabWindow.getByRole("dialog", { name: "Command palette" })).toBeHidden();
    await expect(tabWindow.getByRole("textbox", { name: "Terminal input" })).toBeVisible();

    await app.page.bringToFront();
    await app.page.keyboard.press("Alt+Shift+K");
    const palette = app.page.getByRole("dialog", { name: "Command palette" });
    const paletteInput = palette.getByRole("textbox");
    await expect(paletteInput).toBeFocused();
    await expect(paletteInput).toHaveValue("> ");
    await paletteInput.fill("");
    await paletteInput.press("Escape");
    await expect(palette).toBeHidden();

    const second = await createPackagedProject(app, "Second project");
    await openPackagedProject(app.page, second);
    const firstTab = app.page.getByRole("tab", { name: first.project.name, exact: true });
    const secondTab = app.page.getByRole("tab", { name: second.name, exact: true });
    await firstTab.click();
    const projectWindow = await openInNewWindow(app, secondTab);
    await expect(projectWindow.getByRole("tablist", { name: "Project tabs" }).getByRole("tab")).toHaveText([
      second.name,
    ]);
    await expect(firstTab).toHaveAttribute("aria-selected", "true");
    await expect(secondTab).toHaveCount(0);
    await expect(tabWindow.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
  } finally {
    await disposePackagedApp(app);
  }
});
