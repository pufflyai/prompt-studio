import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the active Markdown slash option opens the image dialog and Escape restores the editor", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/rich-text/markdown-editor/markdown-editor.canvas.tsx#EmptyDocument",
  );
  const editor = preview.getByTestId("content-editable");
  await editor.click();
  await page.keyboard.type("/ima");

  const menu = preview.getByRole("listbox", { name: "Insert content" });
  const image = menu.getByRole("option", { name: "Image" });
  await expect(image).toBeVisible();
  await editor.press("ArrowDown");
  await expect(image).toHaveAttribute("aria-selected", "true");
  await expect(editor).toHaveAttribute("aria-activedescendant", (await image.getAttribute("id"))!);
  await editor.press("Enter");

  const dialog = preview.getByRole("dialog", { name: "Insert image" });
  const url = dialog.getByRole("textbox", { name: "Image URL" });
  await expect(url).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Insert image" })).toBeDisabled();
  await url.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(editor).toBeFocused();
  await expect(menu).toBeHidden();
});

test("Delete preserves a table in a read-only Markdown view", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/rich-text/markdown-editor/markdown-editor-tables.canvas.tsx#ReadOnlyRenderedContent",
  );
  const table = preview.getByRole("region", { name: "Markdown table" });
  await expect(table.getByRole("table")).toBeVisible();
  await table.focus();
  await expect(table).not.toHaveAttribute("aria-description", /Delete/);
  await table.press("Delete");
  await expect(table.getByRole("table")).toBeVisible();
});
