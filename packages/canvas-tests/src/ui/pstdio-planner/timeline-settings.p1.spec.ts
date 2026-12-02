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

test("Timeline settings can retry a track read while milestones stay available", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pstdio-planner/src/views/timeline-settings-panel.canvas.tsx#TracksUnavailable",
  );

  await expect(preview.getByRole("alert")).toHaveText("Could not load tracks.");
  await expect(preview.getByRole("button", { name: "Preview", exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Retry" }).click();
  await expect(preview.getByRole("button", { name: "Product", exact: true })).toBeVisible();
  await expect(preview.getByRole("alert")).toHaveCount(0);
});
