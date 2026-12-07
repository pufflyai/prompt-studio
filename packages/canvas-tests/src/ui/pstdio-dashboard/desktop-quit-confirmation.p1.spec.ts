import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the quit dialog inherits its dark surface and focuses the safe choice", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/modules/desktop/desktop-quit-confirmation.canvas.tsx#ConfirmQuit",
  );
  await preview.getByRole("button", { name: "Quit Prompt Studio" }).click();
  const dialog = preview.getByRole("alertdialog", { name: "Active work is still running" });
  const quit = dialog.getByRole("button", { name: "Cancel work and quit" });
  await expect(quit).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Keep Prompt Studio open" })).toBeFocused();
  expect(await quit.evaluate((el) => getComputedStyle(el).colorScheme)).toBe("dark");
  expect(await quit.evaluate((el) => getComputedStyle(el).getPropertyValue("--ui-foreground").trim())).toBeTruthy();
  await dialog.getByRole("button", { name: "Keep Prompt Studio open" }).click();
  await expect(dialog).toHaveCount(0);
});
