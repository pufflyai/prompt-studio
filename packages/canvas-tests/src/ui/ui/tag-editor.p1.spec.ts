import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "packages/ui/src/components/tag-editor/tag-editor.canvas.tsx";

test("tag names and keyboard order can be changed and reset together", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#ExternalReset`);
  const list = preview.getByRole("list", { name: "Tag options" });
  await preview.getByRole("button", { name: "Rename Medium", exact: true }).click();
  const name = preview.getByRole("textbox", { name: "Rename Medium", exact: true });
  await name.fill("Canceled rename");
  await name.press("Escape");
  await expect(preview.getByRole("button", { name: "Rename Medium", exact: true })).toBeFocused();
  await preview.getByRole("button", { name: "Rename Medium", exact: true }).click();
  await name.fill("Normal");
  await name.press("Enter");
  const grip = preview.getByRole("button", { name: "Reorder Normal", exact: true });
  await grip.press("Alt+ArrowUp");
  await expect(list.getByRole("listitem").first()).toContainText("Normal");
  await expect(grip).toBeFocused();
  await grip.dragTo(list.getByRole("listitem").last());
  await expect(list.getByRole("listitem").last()).toContainText("Normal");
  await preview.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(list.getByRole("listitem").first()).toContainText("Low");
  await expect(list.getByText("Medium", { exact: true })).toBeVisible();
});

test("changing a default protects the new default and preserves per-option commands", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#WithActions`);
  const actions = preview.getByRole("button", { name: "Commands for backlog", exact: true });
  await actions.click();
  const create = preview.getByRole("menuitemcheckbox", { name: "Create", exact: true });
  await expect(create).toBeChecked();
  await create.click();
  await expect(create).not.toBeChecked();
  await create.press("Escape");
  await expect(actions).toHaveText(/None/);
  await actions.press("ArrowDown");
  await expect(create).not.toBeChecked();
  await create.press("Escape");
  const currentDefault = preview.getByRole("button", { name: "Default value", exact: true });
  await currentDefault.click();
  await preview.getByRole("menuitemradio", { name: "ready", exact: true }).click();
  await expect(currentDefault).toHaveText("ready");
  await expect(preview.getByRole("button", { name: "Delete ready", exact: true })).toBeDisabled();
  await expect(preview.getByRole("button", { name: "Delete backlog", exact: true })).toBeEnabled();
});
