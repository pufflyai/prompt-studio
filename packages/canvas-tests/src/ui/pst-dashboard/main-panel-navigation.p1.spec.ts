import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: moving Main must keep its navigation controls and unsaved embedded content together.
test("the navigation header moves Main and preserves its live content", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/panel-arrangement.canvas.tsx#HeaderlessWebview",
  );
  // Desktop keeps a previously visited project mounted before the active one.
  await preview
    .locator("[data-ui-scope]")
    .first()
    .evaluate((active) => {
      const previous = active.ownerDocument.createElement("div");
      previous.dataset.uiScope = "";
      previous.hidden = true;
      previous.inert = true;
      previous.innerHTML =
        '<div><div data-workbench-panel="main"></div><div data-workbench-panel="secondary"></div></div>';
      active.before(previous);
    });
  const main = preview.locator('[data-workbench-panel="main"]:visible');
  const nav = preview.locator('[data-workbench-region="nav"][data-workbench-panel-drag="main"]');
  const secondary = preview.locator('[data-workbench-panel="secondary"]:visible');
  const draft = main.frameLocator('iframe[title="Headerless webview"]').getByRole("textbox", { name: "Webview draft" });
  await draft.fill("Keep Main's unsaved content");
  await expect(main.locator('[data-workbench-region="nav"]')).toBeVisible();
  await expect(nav).toHaveAttribute("data-panel-draggable", "true");
  await draft.press("Tab");
  await expect(preview.getByRole("separator", { name: "Resize Secondary Panel", exact: true })).toBeFocused();

  // Simulate a browser without state-preserving DOM moves during the drag.
  await main.evaluate((element) => {
    Object.defineProperty(element.parentElement!.parentElement!, "moveBefore", {
      configurable: true,
      value: undefined,
    });
  });
  const start = (await nav.boundingBox())!;
  const scale = start.height / (await nav.evaluate((node) => node.getBoundingClientRect().height));
  // A page without a transferable view cannot start a whole-panel drag.
  const crumb = nav.locator("[data-workbench-page-drag-handle]");
  const handle = (await crumb.boundingBox())!;
  const label = handle.x + handle.width / 2;
  await page.mouse.move(label, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(label, handle.y + handle.height / 2 + 28 * scale, { steps: 3 });
  await expect(nav).not.toHaveAttribute("data-panel-dragging", "true");
  await page.mouse.up();
  const x = start.x + start.width / 2;
  await page.mouse.move(x, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, start.y + start.height / 2 + 28 * scale, { steps: 3 });
  await expect(nav).toHaveAttribute("data-panel-dragging", "true");
  // Main stays under the pointer.
  expect((await nav.boundingBox())!.y).toBeCloseTo(start.y + 28 * scale, 0);
  const travel = (await secondary.boundingBox())!.height;
  const moveToBottom = () => page.mouse.move(x, start.y + start.height / 2 + travel, { steps: 12 });
  await moveToBottom();
  // Bottom makes room above it before the release.
  await expect
    .poll(async () => (await secondary.boundingBox())!.y)
    .toBeCloseTo((await main.boundingBox())!.y - travel, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(async () => (await nav.boundingBox())!.y).toBeCloseTo(start.y, 0);
  await expect(draft).toHaveValue("Keep Main's unsaved content");
  await main.evaluate((element) => Reflect.deleteProperty(element.parentElement!.parentElement!, "moveBefore"));
  await page.mouse.move(x, start.y + start.height / 2);
  await page.mouse.down();
  await moveToBottom();
  await page.mouse.up();
  await expect.poll(async () => (await main.boundingBox())!.y > (await secondary.boundingBox())!.y).toBe(true);
  await expect(main.locator('[data-workbench-region="nav"]')).toBeVisible();
  await expect(draft).toHaveValue("Keep Main's unsaved content");

  await nav.focus();
  await nav.press("Shift+F10");
  await preview.getByRole("menuitem", { name: "Move panel to the top", exact: true }).click();
  await expect.poll(async () => (await main.boundingBox())!.y < (await secondary.boundingBox())!.y).toBe(true);
  await expect(draft).toHaveValue("Keep Main's unsaved content");

  await nav.getByRole("button", { name: "Enter Main fullscreen", exact: true }).click();
  await expect(nav).not.toHaveAttribute("data-panel-draggable", "true");
  await nav.getByRole("button", { name: "Exit Main fullscreen", exact: true }).click();
  await expect(draft).toHaveValue("Keep Main's unsaved content");

  await nav.getByRole("button", { name: "Hide Bottom Panel", exact: true }).click();
  await expect(secondary).toBeHidden();
  // Without Bottom, Main still trades places with Side.
  await expect(nav).toHaveAttribute("data-panel-draggable", "true");
  await nav.focus();
  await nav.press("Shift+F10");
  await expect(preview.getByRole("menuitem", { name: "Move panel to the bottom", exact: true })).toHaveCount(0);
  await expect(preview.getByRole("menuitem", { name: "Move panel to the right", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview.locator('[data-workbench-edge-hit^="panel-"]')).toHaveCount(0);
});
