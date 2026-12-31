import { expect, test } from "@playwright/test";

const frame =
  "packages/pst-dashboard/src/modules/projects/components/project-folder-choice.canvas.tsx#WindowControlsOverlay";

test("Main fullscreen keeps its exit button clear of the native window controls", async ({ page }) => {
  await page.goto(`/?frame=${encodeURIComponent(frame)}`);
  const shell = page.frameLocator("[data-verification-host]");
  const canvas = shell.locator(`[data-canvas-item="${frame}"]`);
  await canvas.getByRole("button", { name: /^Select / }).click();
  const preview = canvas.frameLocator("iframe");
  const enter = preview.getByRole("button", { name: "Enter Main fullscreen", exact: true });
  const header = preview.locator("[data-window-title-bar]");
  const project = header.getByRole("button", { name: "Project", exact: true });
  await expect(header.getByRole("navigation", { name: "breadcrumb" })).toBeVisible();
  await expect(header.getByRole("button", { name: "Switch project" }).locator("svg")).toBeVisible();
  await project.click({ button: "right" });
  await expect(preview.getByRole("menuitem", { name: "Project settings" }).locator("svg")).toBeVisible();
  await expect(preview.getByRole("menuitem", { name: "Close Project", exact: true })).toHaveCount(0);
  await expect(preview.getByRole("menuitem", { name: "Open in new window" })).toBeVisible();
  await preview.getByRole("menuitem", { name: "Open in new window" }).click();
  await expect(preview.getByText("Project opened in a new window")).toBeAttached();
  await expect(project).toBeVisible();
  await enter.click();

  const exit = preview.getByRole("button", { name: "Exit Main fullscreen", exact: true });
  await expect(exit).toBeVisible();
  await expect
    .poll(() => exit.evaluate((button) => button.getBoundingClientRect().right <= innerWidth - 140))
    .toBe(true);
  await expect(preview.getByRole("button", { name: "Switch project", exact: true })).toBeHidden();
  await expect(project).toBeHidden();
  await expect(preview.getByRole("list", { name: "Other editors", exact: true })).toBeVisible();
  await shell.locator("[data-canvas-viewport]").press("f");
  await exit.click();
  await expect(enter).toBeFocused();
  await expect(project).toBeVisible();
});
