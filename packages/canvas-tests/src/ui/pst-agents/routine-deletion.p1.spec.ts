import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("keyboard users can cancel a routine deletion and finish interrupted cleanup", async ({ page }) => {
  const preview = await openCanvasPreview(page, "extensions/pst-agents/src/ui/supervisor.canvas.tsx#DeletionRecovery");
  const button = (name: string) => preview.getByRole("button", { name, exact: true });
  const remove = button("Delete routine");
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
