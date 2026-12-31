import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the project file row keeps its path when the explorer closes", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pstdio-files/src/file-explorer.canvas.tsx#FileOperations");
  const header = preview.locator("header").filter({ hasText: "notes.md" });
  await expect(preview.getByRole("button", { name: /^(Back|Forward)$/ })).toHaveCount(0);
  await preview.getByRole("option", { name: "notes.md" }).click();
  await expect(header.getByText("notes.md")).toBeVisible();
  const toggle = preview
    .locator('header:not([aria-label="Main"])')
    .getByRole("button", { name: /^(Open|Close) Files$/ });
  await expect(toggle).toHaveAccessibleName("Close Files");
  // Canvas scales the whole frame to fit the preview. Check the icon before that transform.
  await expect(header.locator("svg")).toHaveCSS("width", "12px");
  await expect(header.getByRole("button")).toHaveCount(0);
  await toggle.click();
  await expect(preview.getByRole("option", { name: "notes.md" })).toBeHidden();
  await expect(toggle).toHaveAccessibleName("Open Files");
  await expect(header.getByRole("button", { name: "Open Files" })).toBeVisible();
  await expect(header.getByText("notes.md")).toBeVisible();
  await toggle.click();
  await expect(preview.getByRole("option", { name: "notes.md" })).toBeVisible();
});

test("workspace links float over Files and Changes and dismiss on outside click", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pstdio-workspaces/src/workspaces.canvas.tsx#WorkspaceFilesAndChanges",
  );
  const links = preview.getByRole("button", { name: "Related resources" });
  const tabRow = preview.locator("header").filter({ hasText: "Changes" });
  const toggle = preview.locator('header:not([aria-label="Main"])').getByRole("button", { name: "Close Files" });
  await expect(toggle).toBeVisible();
  await expect(tabRow.getByRole("button", { name: "Close Files" })).toHaveCount(0);
  await expect(tabRow.getByText("README.md")).toHaveCount(0);
  await expect(preview.getByRole("button", { name: /^(Back|Forward)$/ })).toHaveCount(0);
  await links.click();
  const session = preview.getByText("Review changes", { exact: true });
  await expect(preview.getByRole("dialog", { name: "Related resources" })).toBeVisible();
  await expect(session).toBeVisible();
  await preview.getByRole("tab", { name: "Changes", exact: true }).click();
  await expect(session).toBeHidden();
  await links.click();
  await expect(session).toBeVisible();
  await expect(toggle).toBeHidden();
  await links.click();
  await expect(session).toBeHidden();
});
