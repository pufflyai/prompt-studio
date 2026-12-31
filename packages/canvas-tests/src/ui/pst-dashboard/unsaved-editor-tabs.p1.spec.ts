import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("unsaved edits remain accessible without clipping Close in a crowded tab", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/region-tabs-crowded.canvas.tsx#UnsavedEditors",
  );
  const dots = preview.locator("[data-tab-unsaved]");
  await expect(dots).toHaveCount(0);
  const guest = (title: string) => preview.frameLocator(`iframe[title="${title} editor"]`);
  for (const title of ["Preview", "a-very-long-resource-name-component.tsx", "Diff"]) {
    await preview.getByRole("tab", { name: title, exact: true }).dispatchEvent("click");
    await guest(title).getByLabel("Draft").fill("My draft");
  }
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
        const label = element.querySelector("[data-tab-label]")!.getBoundingClientRect();
        const dot = element.querySelector("[data-tab-unsaved]")!.getBoundingClientRect();
        const close = element.querySelector("[data-tab-close]")!.getBoundingClientRect();
        return {
          width: bounds.width,
          dot: dot.width,
          clearOfLabel: dot.left - label.right >= 4,
          separated: dot.right <= close.left,
          fits: close.right <= bounds.right,
        };
      }),
    ).toEqual({ width: 58, dot: 6, clearOfLabel: true, separated: true, fits: true });
  }
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("Alt");
  const previews = preview.locator("[data-keyboard-tab-shortcut]");
  await expect(previews.first()).toBeVisible();
  await expect
    .poll(() =>
      previews.evaluateAll((items) => {
        const boxes = items.map((item) => item.closest('[role="tooltip"]')!.getBoundingClientRect());
        return (
          boxes.length > 1 &&
          boxes.every((box, index) =>
            boxes
              .slice(index + 1)
              .every(
                (other) =>
                  box.right <= other.left ||
                  other.right <= box.left ||
                  box.bottom <= other.top ||
                  other.bottom <= box.top,
              ),
          )
        );
      }),
    )
    .toBe(true);
  for (const tab of await tabs.all()) {
    expect(await tab.evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(58);
  }
  await page.keyboard.up("Alt");
  await expect(preview.locator("[data-keyboard-tab-shortcut]")).toHaveCount(0);
  await page.keyboard.up("ControlOrMeta");
  await expect(preview.locator('[aria-label="Favorite"]')).toBeVisible();
  const editor = guest("Diff");
  const previous = await editor.owner().elementHandle();
  await preview.getByRole("button", { name: "Switch document" }).dispatchEvent("click");
  const next = preview.getByRole("tab", { name: "Next", exact: true });
  await expect(next).toBeVisible();
  expect(await previous!.evaluate((frame) => frame.isConnected)).toBe(false);
  await expect(next).not.toHaveAccessibleDescription("Unsaved changes");
  await expect(editor.getByLabel("Draft")).toHaveValue("");
  await editor.getByLabel("Draft").fill("Another draft");
  await expect(next).toHaveAccessibleDescription("Unsaved changes");
  await preview.getByRole("button", { name: "Finish old save" }).dispatchEvent("click");
  await expect(preview.getByText("Old save rejected")).toBeVisible();
  await expect(next).toHaveAccessibleDescription("Unsaved changes");
  const toggle = preview.getByRole("button", { name: "Toggle activity" });
  await toggle.dispatchEvent("click");
  await expect(next).toHaveAccessibleDescription(/New activity Unsaved changes|Unsaved changes New activity/);
  await next.focus();
  await expect(next.locator("[data-tab-close]")).toHaveCSS("opacity", "1");
  expect(
    await next.evaluate((tab) => {
      const bounds = tab.getBoundingClientRect();
      const label = tab.querySelector("[data-tab-label]")!.getBoundingClientRect();
      const [left, right, close] = Array.from(
        tab.querySelectorAll("[data-tab-activity],[data-tab-unsaved],[data-tab-close]"),
        (item) => item.getBoundingClientRect(),
      );
      return (
        bounds.width === 68 &&
        left.left - label.right >= 4 &&
        right.left - left.right >= 4 &&
        left.width === 6 &&
        right.width === 6 &&
        right.right <= close.left &&
        close.right <= bounds.right
      );
    }),
  ).toBe(true);
  await editor.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(next).toHaveAccessibleDescription("New activity");
  expect(
    await next.evaluate((tab) => {
      const bounds = tab.getBoundingClientRect();
      const label = tab.querySelector("[data-tab-label]")!.getBoundingClientRect();
      const dot = tab.querySelector("[data-tab-activity]")!.getBoundingClientRect();
      const close = tab.querySelector("[data-tab-close]")!.getBoundingClientRect();
      return { width: bounds.width, clearOfLabel: dot.left - label.right >= 4, fits: close.right <= bounds.right };
    }),
  ).toEqual({ width: 58, clearOfLabel: true, fits: true });
  await editor.getByLabel("Draft").fill("Another draft");
  await expect(next.locator("[data-tab-unsaved]")).toBeVisible();
  await toggle.dispatchEvent("click");
  await expect(next).toHaveAccessibleDescription("Unsaved changes");
  await preview.getByRole("button", { name: "Move first to Side" }).dispatchEvent("click");
  const moved = preview.locator('[data-workbench-panel="side"]').getByRole("tab", { name: "Next", exact: true });
  await expect(moved).toHaveAccessibleDescription("Unsaved changes");
  await expect(editor.getByLabel("Draft")).toHaveValue("Another draft");
  await editor.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(moved).not.toHaveAccessibleDescription("Unsaved changes");
  await editor.getByLabel("Draft").fill("Closing");
  await expect(moved).toHaveAccessibleDescription("Unsaved changes");
  await moved.getByRole("button", { name: "Close Next" }).dispatchEvent("click");
  await expect(moved).toHaveCount(0);
  await expect(dots).toHaveCount(2);
});
