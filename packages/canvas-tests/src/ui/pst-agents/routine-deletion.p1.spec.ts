import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("keyboard users can cancel a routine deletion and finish interrupted cleanup", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  const button = (name: string) => preview.getByRole("button", { name, exact: true });
  const remove = button("Delete routine");
  const sync = preview.getByRole("checkbox", { name: "Project sync" });
  await sync.check();
  await expect(remove.first()).toBeDisabled();
  await expect(preview.getByText("Deleting routines requires a local project.", { exact: true })).toBeVisible();
  await sync.uncheck();
  await expect(remove.first()).toBeEnabled();
  await expect(remove.nth(1)).toBeDisabled();
  await remove.first().press("Enter");
  await expect(button("Cancel")).toBeFocused();
  await expect(remove.first()).toHaveAccessibleDescription(/history/);
  await button("Cancel").press("Enter");
  await expect(remove.first()).toBeFocused();
  await remove.first().press("Enter");
  await remove.first().press("Enter");
  await expect(preview.getByRole("alert")).toBeVisible();
  await expect(button("Retry")).toHaveCount(0);
  await expect(button("Finish deletion")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button("Finish deletion")).toHaveCount(0);
  await expect(preview.getByRole("alert")).toHaveCount(0);
  await expect(button("Add routine")).toBeFocused();
  await expect(remove).toHaveCount(1);
  await expect(remove).toBeDisabled();
});

test("scheduler recovery clears the failed delete and restores keyboard focus", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  const remove = preview.getByRole("button", { name: "Delete routine", exact: true }).first();
  await remove.press("Enter");
  await remove.press("Enter");
  await expect(preview.getByRole("alert")).toBeVisible();
  const finish = preview.getByRole("button", { name: "Finish deletion" });
  await expect(finish).toBeFocused();
  // Fire the background event without moving keyboard focus to the preview control.
  await preview.getByRole("button", { name: "Run scheduler" }).dispatchEvent("click");
  await expect(finish).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Add routine" })).toBeFocused();
  await expect(preview.getByRole("alert")).toHaveCount(0);
});

test("sync starting during recovery moves focus to an available control", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  const remove = preview.getByRole("button", { name: "Delete routine", exact: true }).first();
  await remove.press("Enter");
  await remove.press("Enter");
  const finish = preview.getByRole("button", { name: "Finish deletion" });
  await expect(finish).toBeFocused();
  await preview.getByRole("checkbox", { name: "Project sync" }).dispatchEvent("click");
  await expect(finish).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Add routine" })).toBeFocused();
});

test("external deletion preserves unsaved text and prevents saving the removed routine", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  await preview.getByRole("button", { name: "Edit", exact: true }).first().click();
  const title = preview.getByRole("textbox", { name: /Title/ });
  await title.fill("Unsaved update");
  const save = preview.getByRole("button", { name: "Save routine" });
  await expect(save).toBeEnabled();
  await preview.getByRole("button", { name: "Move to later page" }).click();
  await expect(preview.getByText("Check 19", { exact: true })).toBeAttached();
  await expect(title).toHaveValue("Unsaved update");
  await expect(save).toBeEnabled();
  await preview.getByRole("button", { name: "Delete on another client" }).click();
  await expect(save).toBeDisabled();
  await expect(title).toHaveValue("Unsaved update");
  await expect(preview.getByRole("alert")).toBeVisible();
  const cancel = preview.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancel).toBeEnabled();
  await cancel.press("Enter");
  await expect(title).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Add routine" })).toBeEnabled();
});

test("an externally interrupted deletion keeps keyboard focus on recovery", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  await preview.getByRole("button", { name: "Edit", exact: true }).first().focus();
  await preview.getByRole("button", { name: "Start cleanup elsewhere" }).dispatchEvent("click");
  await expect(preview.getByRole("button", { name: "Finish deletion" })).toBeFocused();
});

test("external cleanup cannot discard a blurred editor draft", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  await preview.getByRole("button", { name: "Edit", exact: true }).first().click();
  const title = preview.getByRole("textbox", { name: /Title/ });
  await title.fill("Keep these changes");
  await title.blur();
  await preview.getByRole("button", { name: "Start cleanup elsewhere" }).dispatchEvent("click");
  await expect(preview.getByRole("alert")).toBeVisible();
  await expect(title).toHaveValue("Keep these changes");
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(preview.getByRole("button", { name: "Finish deletion" })).toBeFocused();
});

test("moving an interrupted routine off page does not hide the failure", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  const remove = preview.getByRole("button", { name: "Delete routine", exact: true }).first();
  await remove.click();
  await remove.click();
  await expect(preview.getByRole("alert")).toBeVisible();
  await preview.getByRole("button", { name: "Move to later page" }).click();
  await expect(preview.getByText("Check 19", { exact: true })).toBeAttached();
  await expect(preview.getByRole("alert")).toBeVisible();
  await preview.getByRole("button", { name: "Add routine" }).click();
  await preview.getByRole("textbox", { name: /Title/ }).fill("Independent routine");
  await preview.locator('[contenteditable="true"]').fill("Check the queue");
  await expect(preview.getByRole("button", { name: "Save routine" })).toBeEnabled();
  await expect(preview.getByRole("alert")).toHaveCount(0);
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(preview.getByRole("alert")).toBeVisible();
  await preview.getByRole("button", { name: "Run scheduler" }).click();
  await expect(preview.getByRole("alert")).toHaveCount(0);
});

test("a new revision cancels confirmation and returns focus to the routine", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  const remove = preview.getByRole("button", { name: "Delete routine", exact: true }).first();
  await remove.press("Enter");
  const cancel = preview.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancel).toBeFocused();
  await preview.getByRole("button", { name: "Update elsewhere" }).dispatchEvent("click");
  await expect(cancel).toHaveCount(0);
  await expect(remove).toBeFocused();
});
