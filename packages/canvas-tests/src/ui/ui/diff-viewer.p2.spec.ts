import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const diffViewer = "packages/ui/src/components/diff-viewer/diff-viewer.canvas.tsx";

test("diff view options support keyboard selection and keep file search usable", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${diffViewer}#Default`);
  const options = preview.getByRole("button", { name: "Diff view options" });
  await options.press("ArrowDown");
  await expect(preview.getByRole("menuitemradio", { name: "Unified" })).toBeChecked();
  const split = preview.getByRole("menuitemradio", { name: "Split" });
  await split.focus();
  await page.keyboard.press("Enter");
  await expect(options).toBeFocused();
  await options.press("ArrowDown");
  await expect(split).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();

  const search = preview.getByRole("textbox", { name: "Search files" });
  await search.fill("legacy-diff-panel");
  await expect(preview.getByTestId("diff-card")).toHaveCount(1);
  await expect(preview.getByTestId("diff-card-header")).toContainText("legacy-diff-panel.tsx");
});

test("image diffs preserve both previews", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${diffViewer}#BinaryAndImage`);
  await expect(preview.getByRole("img", { name: "Before the change" })).toBeVisible();
  await expect(preview.getByRole("img", { name: "After the change" })).toBeVisible();
});
