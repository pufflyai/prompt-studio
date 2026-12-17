import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: dismissal must leave the trigger usable instead of reopening an overlay.
for (const [name, role, content] of [
  ["Menu with an ID", "menu", undefined],
  ["Menu with a tooltip", "menu", undefined],
  ["Uncontrolled popover", "dialog", "Uncontrolled details"],
  ["Popover with an ID", "dialog", "Details"],
  ["Searchable menu", "menu", undefined],
  ["Searchable menu without an ID", "menu", undefined],
  ["Resource actions", "menu", undefined],
  ["Row menu", "menu", undefined],
] as const) {
  test(`${name} closes when its trigger is clicked again`, async ({ page }) => {
    const preview = await openCanvasPreview(
      page,
      "packages/ui/examples/gallery/gallery/overlays.canvas.tsx#TriggerToggles",
    );
    const trigger = preview.getByRole("button", { name, exact: true });
    const overlay = preview.getByRole(role, content ? { name: content, exact: true } : {});
    await trigger.click();
    await expect(overlay).toBeVisible();
    await trigger.click();
    await expect(overlay).toBeHidden();
    await trigger.click();
    await expect(overlay).toBeVisible();
    await preview.getByRole("button", { name: "Outside", exact: true }).click();
    await expect(overlay).toBeHidden();
    await trigger.focus();
    await trigger.press("Enter");
    await expect(overlay).toBeVisible();
    await overlay.press("Escape");
    await expect(overlay).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

// Critical: a menu without a name leaves screen reader users unable to tell which control they opened.
for (const name of [
  "Menu with an ID",
  "Menu with a tooltip",
  "Searchable menu",
  "Searchable menu without an ID",
  "Resource actions",
]) {
  test(`${name} names its menu after the trigger`, async ({ page }) => {
    const preview = await openCanvasPreview(
      page,
      "packages/ui/examples/gallery/gallery/overlays.canvas.tsx#TriggerToggles",
    );
    await preview.getByRole("button", { name, exact: true }).click();
    await expect(preview.getByRole("menu", { name, exact: true })).toBeVisible();
  });
}

// Critical: selecting a resource tab must dismiss its context menu without changing tabs.
test("clicking a tab closes its right-click menu", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/examples/api/api.canvas.tsx#ResourceTabs",
  );
  await preview.getByRole("button", { name: "Preview Beta", exact: true }).click();
  const tab = preview.getByRole("tab", { name: "Beta.md", exact: true });
  const menu = preview.getByRole("menu", { name: "Beta.md context menu", exact: true });
  await tab.click({ button: "right" });
  await expect(menu).toBeVisible();
  // The context menu starts at the right-click point, so its label covers the tab's center.
  // Click the still-visible edge as a person would, rather than asking Playwright to click through it.
  await tab.click({ position: { x: 4, y: 4 } });
  await expect(menu).toBeHidden();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await tab.press("Shift+F10");
  await expect(menu).toBeVisible();
  await menu.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tab).toBeFocused();
});
