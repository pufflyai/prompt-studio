import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("unsaved edits remain accessible without clipping Close in a crowded tab", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/region-tabs-crowded.canvas.tsx#UnsavedEditors",
  );
  const dots = preview.locator("[data-tab-unsaved]");
  await expect(dots).toHaveCount(0);
  await preview.getByRole("button", { name: "Edit first three" }).click();
  await expect(dots).toHaveCount(3);
  const tabs = preview.locator('[role="tab"]:has([data-tab-unsaved])');
  await expect(tabs).toHaveCount(3);
  for (const tab of await tabs.all()) {
    await expect(tab).toHaveAccessibleDescription("Unsaved changes");
    await tab.focus();
    await expect(tab.locator("[data-tab-close]")).toHaveCSS("opacity", "1");
    expect(
      await tab.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const dot = element.querySelector("[data-tab-unsaved]")!.getBoundingClientRect();
        const close = element.querySelector("[data-tab-close]")!.getBoundingClientRect();
        return {
          width: bounds.width,
          dot: dot.width,
          separated: dot.right <= close.left,
          fits: close.right <= bounds.right,
        };
      }),
    ).toEqual({ width: 48, dot: 6, separated: true, fits: true });
  }
  await page.keyboard.down("Alt");
  await expect(tabs.first().locator("[data-keyboard-tab-shortcut]")).toBeVisible();
  for (const tab of await tabs.all()) {
    expect(
      await tab.evaluate((element) => {
        const shortcut = element.querySelector("[data-keyboard-tab-shortcut]")!.getBoundingClientRect();
        const bounds = element.getBoundingClientRect();
        const close = element.querySelector("[data-tab-close]")!.getBoundingClientRect();
        const dot = element.querySelector("[data-tab-unsaved]")!.getBoundingClientRect();
        return (
          shortcut.left >= bounds.left &&
          shortcut.right <= dot.left &&
          dot.right <= close.left &&
          close.right <= bounds.right
        );
      }),
    ).toBe(true);
  }
  await page.keyboard.up("Alt");
  await expect(preview.locator('[aria-label="Favorite"]')).toBeVisible();
  await preview.getByRole("button", { name: "Move first to Side" }).click();
  await expect(dots).toHaveCount(3);
  await preview.getByRole("button", { name: "Save edits" }).click();
  await expect(dots).toHaveCount(0);
});
