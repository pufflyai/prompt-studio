import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the project file row keeps its path when the explorer closes", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pstdio-files/src/file-explorer.canvas.tsx#FileOperations");
  const header = preview.locator("header");
  await preview.getByRole("option", { name: "notes.md" }).click();
  await expect(header.getByText("notes.md")).toBeVisible();
  const toggle = header.getByRole("button", { name: "Files", exact: true });
  await toggle.click();
  await expect(preview.getByRole("option", { name: "notes.md" })).toBeHidden();
  await expect(header.getByText("notes.md")).toBeVisible();
  await toggle.click();
  await expect(preview.getByRole("option", { name: "notes.md" })).toBeVisible();
});

test("workspace links can open beside Files and Changes", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pstdio-workspaces/src/workspaces.canvas.tsx#WorkspaceFilesAndChanges",
  );
  const links = preview.getByRole("button", { name: "Related resources" });
  await links.click();
  const session = preview.getByText("Review changes", { exact: true });
  await expect(session).toBeVisible();
  await preview.getByRole("tab", { name: "Changes", exact: true }).click();
  await expect(session).toBeVisible();
  await links.click();
  await expect(session).toBeHidden();
});
