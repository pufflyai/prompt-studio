import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the reviewer picker accepts the only available harness and its model by keyboard", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/settings/settings-consistency.canvas.tsx#Settings",
  );
  await preview.getByText("Workflow & automation", { exact: true }).click();

  const picker = preview.getByRole("button", { name: "Reviewer model Select model", exact: true });
  await picker.press("ArrowDown");
  const menu = preview
    .getByRole("menu")
    .filter({ has: preview.getByRole("menuitem", { name: "Harness", exact: true }) });
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("menuitem", { name: "Codex", exact: true })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  const model = "example-provider/very-long-unbroken-model-identifier-with-version-and-build-metadata";
  await expect(menu.getByRole("menuitem", { name: model, exact: true })).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(preview.getByRole("button", { name: `Reviewer model ${model}`, exact: true })).toBeVisible();
});
