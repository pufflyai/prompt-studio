import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: settings navigation and modal dismissal must not silently drop pending edits.
test("settings preserve edits on Stay and guard both navigation and closing", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/settings/settings-consistency.canvas.tsx#Settings",
  );
  await preview.getByText("Project folder", { exact: true }).click();
  const name = preview.getByRole("textbox");
  await expect(name).toHaveValue("Prompt Studio");
  await name.fill("New name");
  await preview.getByText("Appearance", { exact: true }).click();
  await expect(preview.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await preview.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(name).toHaveValue("New name");
  await preview.getByText("Appearance", { exact: true }).click();
  await preview.getByRole("button", { name: "Save and leave", exact: true }).click();
  await expect(preview.getByRole("heading", { name: "Appearance", exact: true })).toBeVisible();
  await preview.getByText("Project folder", { exact: true }).click();
  await name.fill("Another edit");
  // The Settings overlay is named after the page it shows.
  const settings = preview.getByRole("dialog", { name: "Project folder", exact: true });
  await settings.getByRole("button", { name: "Close Project folder", exact: true }).click();
  await expect(preview.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await preview.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(settings).toHaveCount(0);
});

// Critical: immediate deletion must be confirmed and its header control must unmount when leaving the template.
test("template header deletion requires confirmation and stays scoped to its page", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/settings/settings-consistency.canvas.tsx#Settings",
  );
  await preview.getByText("Bug fix", { exact: true }).click();
  const header = preview.locator("header").filter({ has: preview.getByRole("heading", { name: "Bug fix" }) });
  await header.getByRole("button", { name: "Delete template", exact: true }).click();
  await expect(preview.getByRole("dialog").filter({ hasText: "Deletion is permanent." })).toBeVisible();
  await preview.getByText("Close", { exact: true }).click();
  await expect(preview.getByRole("dialog").filter({ hasText: "Deletion is permanent." })).toHaveCount(0);
  await preview.getByText("Create ticket", { exact: true }).first().click();
  await expect(preview.getByRole("heading", { name: "Create ticket", exact: true })).toBeVisible();
  await expect(preview.getByRole("button", { name: "Delete template", exact: true })).toHaveCount(0);
});
