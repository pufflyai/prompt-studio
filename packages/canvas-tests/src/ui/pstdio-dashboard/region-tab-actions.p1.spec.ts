import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("a keep-open tab action runs immediately and dismissal does not replay it", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/workbench/shell/region/region-tab-actions.canvas.tsx#EditableTitleAndBoundResource",
  );
  await preview.getByRole("button", { name: "Note actions" }).click();
  const action = preview.getByRole("menuitem", { name: "Next revision" });
  await action.click();
  await expect(preview.getByText("No action run → next", { exact: true })).toBeVisible();
  await expect(action).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(action).toHaveCount(0);
  await expect(preview.getByText("No action run → next", { exact: true })).toBeVisible();
});

test("the keyboard tab menu reopens the latest closed tab in its own panel", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/workbench/shell/region/region-tabs.canvas.tsx#MultipleItems",
  );
  const firstSideTab = preview.getByRole("tab", { name: "side first" });
  const secondSideTab = preview.getByRole("tab", { name: "side second" });
  await secondSideTab.click();
  const close = preview.getByRole("button", { name: "Close side second" });
  await expect(close).toHaveCSS("height", await close.evaluate((node) => getComputedStyle(node).width));
  await expect(close).toHaveAttribute("tabindex", "-1");
  await secondSideTab.press("Tab");
  await expect(close).not.toBeFocused();
  await expect(preview.getByRole("button", { name: "Close side first" })).not.toBeFocused();
  await preview.getByRole("button", { name: "Close side second" }).click();
  await expect(secondSideTab).toHaveCount(0);

  await firstSideTab.focus();
  await firstSideTab.press("Shift+F10");
  const reopen = preview.getByRole("menuitem", { name: "Reopen closed tab" });
  await expect(reopen).toBeVisible();
  const menu = preview.getByRole("menu", { name: "side first context menu" });
  await menu.press("End");
  await menu.press("ArrowUp");
  await expect(menu).toHaveAttribute("aria-activedescendant", (await reopen.getAttribute("id")) as string);
  await menu.press("Enter");
  await expect(secondSideTab).toHaveAttribute("aria-selected", "true");
});
