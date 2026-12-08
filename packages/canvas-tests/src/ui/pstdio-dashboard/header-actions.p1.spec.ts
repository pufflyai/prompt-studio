import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the native page action bar aligns its controls to the trailing edge", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/workbench/canvases/react/header/content-header.canvas.tsx#PageHeaderActions",
  );
  const toolbar = preview.getByRole("toolbar", { name: "Header actions", exact: true });
  const action = toolbar.getByRole("button", { name: "Open Tools", exact: true });
  await expect(action).toBeVisible();
  expect(await toolbar.evaluate((element) => element.clientWidth)).toBeGreaterThan(100);
  await expect
    .poll(() =>
      action.evaluate((element) => {
        const toolbar = element.closest('[role="toolbar"]')!;
        return toolbar.getBoundingClientRect().right - element.getBoundingClientRect().right;
      }),
    )
    .toBeLessThan(16);
  await action.click();
  await expect(preview.getByText("Notes has no header controls or view menus.")).toBeVisible();
});
