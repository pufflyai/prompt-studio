import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: settings navigation and modal dismissal must not silently drop pending edits.
test("settings preserve edits on Stay and guard both navigation and closing", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/workbench/shell/settings/settings-consistency.canvas.tsx#Settings",
  );
  const limit = preview.getByRole("spinbutton", { name: "Maximum concurrent sessions" });
  await expect(limit).toHaveValue("4");
  await limit.fill("8");
  await preview.getByText("Appearance", { exact: true }).click();
  await expect(preview.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await preview.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(limit).toHaveValue("8");
  await preview.getByText("Appearance", { exact: true }).click();
  await preview.getByRole("button", { name: "Save and leave", exact: true }).click();
  await expect(preview.getByRole("heading", { name: "Appearance", exact: true })).toBeVisible();
  await preview.getByText("Runtime", { exact: true }).click();
  await limit.fill("12");
  // The Settings overlay is named after the page it shows.
  const settings = preview.getByRole("dialog", { name: "Runtime", exact: true });
  await settings.getByRole("button", { name: "Close Runtime", exact: true }).click();
  await expect(preview.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await preview.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(settings).toHaveCount(0);
});

// Critical: unlimited concurrency must be an explicit, reversible draft rather than an empty number field.
test("concurrency toggle stages unlimited sessions and Reset restores the saved limit", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/workbench/shell/settings/settings-consistency.canvas.tsx#Settings",
  );
  const toggle = preview.getByRole("switch", { name: "Limit concurrent sessions" });
  const limit = preview.getByRole("spinbutton", { name: "Maximum concurrent sessions" });
  const save = preview.getByRole("button", { name: "Save", exact: true });
  const reset = preview.getByRole("button", { name: "Reset", exact: true });
  await expect(save).toHaveCount(0);
  await expect(reset).toHaveCount(0);
  await expect(toggle).toBeChecked();
  await limit.press("ArrowUp");
  await expect(limit).toHaveValue("5");
  await reset.click();
  await expect(limit).toHaveValue("4");
  await toggle.press("Space");
  await expect(limit).toHaveCount(0);
  await expect(save).toBeEnabled();
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(toggle).toBeChecked();
  await expect(limit).toHaveValue("4");
  await expect(save).toHaveCount(0);
  await expect(reset).toHaveCount(0);
  await toggle.press("Space");
  await preview.getByRole("button", { name: "Save", exact: true }).click();
  await expect(save).toHaveCount(0);
  await expect(reset).toHaveCount(0);
  await toggle.press("Space");
  await expect(limit).toHaveValue("1");
  await preview.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(toggle).not.toBeChecked();
  await expect(limit).toHaveCount(0);
  await expect(save).toHaveCount(0);
  await expect(reset).toHaveCount(0);
});

// Critical: immediate deletion must be confirmed and its header control must unmount when leaving the template.
test("template header deletion requires confirmation and stays scoped to its page", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/workbench/shell/settings/settings-consistency.canvas.tsx#Settings",
  );
  await preview.getByText("Bug fix", { exact: true }).click();
  const header = preview.locator("header").filter({ has: preview.getByRole("heading", { name: "Bug fix" }) });
  await header.getByRole("button", { name: "Delete template", exact: true }).click();
  const confirmation = preview.getByRole("dialog", { name: "Delete template", exact: true });
  await expect(confirmation).toContainText("Deletion is permanent.");
  const cancel = confirmation.getByRole("button", { name: "Close", exact: true });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(confirmation).toHaveCount(0);
  await preview.getByText("Create ticket", { exact: true }).first().click();
  await expect(preview.getByRole("heading", { name: "Create ticket", exact: true })).toBeVisible();
  await expect(preview.getByRole("button", { name: "Delete template", exact: true })).toHaveCount(0);
});

// Critical: a single selection uses radio semantics and closing it returns focus to the setting.
test("Appearance radio choices update the floating panel preference", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/modules/settings/components/appearance-settings-panel.canvas.tsx#Default",
  );
  const snap = preview.getByRole("button", { name: "Snap to alignment", exact: true });
  await snap.press("ArrowDown");
  await expect(preview.getByRole("menuitemradio", { name: "Snap to alignment", exact: true })).toBeChecked();
  await preview.getByRole("menuitemradio", { name: "Move freely", exact: true }).click();
  const free = preview.getByRole("button", { name: "Move freely", exact: true });
  await expect(free).toBeFocused();
  await free.press("ArrowDown");
  await expect(preview.getByRole("menuitemradio", { name: "Move freely", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(preview.getByRole("menu")).toBeHidden();
  await expect(free).toBeFocused();
});
