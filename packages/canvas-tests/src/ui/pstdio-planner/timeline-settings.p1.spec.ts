import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("Timeline settings let keyboard users open and edit a saved milestone", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pstdio-planner/src/views/timeline-settings-panel.canvas.tsx#Default",
  );

  await expect(preview.getByText("Tracks", { exact: true })).toBeVisible();
  await expect(preview.getByText("Product", { exact: true })).toBeVisible();
  const milestone = preview.getByRole("button", { name: "Preview", exact: true });
  await milestone.press("Enter");
  const dialog = preview.getByRole("dialog", { name: "Edit milestone" });
  await dialog.getByLabel("Name (optional)").fill("Customer preview");
  await dialog.getByLabel("Date", { exact: true }).fill("2026-12-15");
  await dialog.getByRole("button", { name: "Save milestone" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Customer preview" })).toHaveAccessibleDescription("2026-12-15");
});
