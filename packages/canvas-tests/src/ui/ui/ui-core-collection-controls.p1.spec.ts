import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const gallery = "packages/ui-core/examples/gallery/component-gallery.canvas.tsx";

test("filter operators change the predicate independently of the selected value", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#CollectionActions`);
  await frame.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(frame.getByRole("textbox")).toHaveCount(1);
  const search = frame.getByRole("textbox", { name: "Filter properties and values", exact: true });
  await search.fill("Queued");
  await expect(frame.getByRole("button", { name: "Status", exact: true })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Running", exact: true })).toHaveCount(0);
  const queued = frame.getByRole("button", { name: "Queued", exact: true });
  await queued.click();
  await expect(queued).toHaveAttribute("aria-pressed", "true");
  await expect(frame.getByRole("checkbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const filter = frame.getByRole("group", { name: "Status filter", exact: true });
  await expect(filter.getByRole("button", { name: "Change status operator: is", exact: true })).toBeVisible();
  await expect(filter.getByRole("button", { name: "Edit status values", exact: true })).toHaveText("Queued");
  const items = frame.getByRole("listitem");
  await expect(items).toHaveCount(1);

  await filter.getByRole("button", { name: "Change status operator: is", exact: true }).click();
  const selected = frame.getByRole("menuitemradio", { name: "is", exact: true, checked: true });
  const indicator = selected.locator('[data-slot="menu-item-indicator"]');
  await expect(indicator).toBeVisible();
  expect(
    await selected.evaluate((item) => {
      const bounds = item.getBoundingClientRect();
      const check = item.querySelector('[data-slot="menu-item-indicator"]')!.getBoundingClientRect();
      return bounds.right - check.right < check.left - bounds.left;
    }),
  ).toBe(true);
  await frame.getByRole("menuitemradio", { name: "is not", exact: true }).click();
  await expect(filter.getByRole("button", { name: "Change status operator: is not", exact: true })).toBeVisible();
  await expect(filter.getByRole("button", { name: "Edit status values", exact: true })).toHaveText("Queued");
  await expect(items).toHaveCount(3);

  await filter.getByRole("button", { name: "Edit status values", exact: true }).click();
  const value = frame.getByRole("menuitemcheckbox", { name: "Queued", exact: true, checked: true });
  await expect(value.locator('[data-slot="menu-item-indicator"]')).toBeVisible();
  await page.keyboard.press("Escape");

  await filter.getByRole("button", { name: "Clear status filter", exact: true }).click();
  await expect(items).toHaveCount(4);
});

test("data table loads more on scroll, preserves selection, and edits rows", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#DataTable`);
  const table = frame.getByRole("table", { name: "Release changes", exact: true });
  await expect(table.getByRole("row")).toHaveCount(13);
  await expect(table.getByRole("button", { name: "Resize Due column", exact: true })).toHaveCount(0);

  await table.getByRole("checkbox", { name: "Select Refresh foundations gallery" }).click();
  const selection = frame.getByRole("group", { name: "Selection actions" });
  await expect(selection).toContainText("1 selected");
  const viewport = frame.locator('[data-slot="scroll-area-viewport"]').filter({ has: table });
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(table.getByRole("row")).toHaveCount(17);
  expect(await viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(selection).toContainText("1 selected");
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const lastRow = await table.getByRole("row").last().boundingBox();
  const bubble = await selection.boundingBox();
  if (!lastRow || !bubble) throw new Error("The final row and the selection bubble should both be visible");
  expect(lastRow.y + lastRow.height).toBeLessThan(bubble.y);

  await table.getByRole("button", { name: "Edit Refresh foundations gallery", exact: true }).click();
  const editor = table.getByRole("textbox", { name: "Edit Refresh foundations gallery", exact: true });
  await editor.fill("Refresh UI Core gallery");
  await editor.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(editor).toBeFocused();
  await editor.press("Enter");
  await table.getByRole("button", { name: "Actions for Refresh UI Core gallery", exact: true }).click();
  await frame.getByRole("menuitem", { name: "Open details", exact: true }).click();
  await expect(frame.getByRole("dialog", { name: "Refresh UI Core gallery", exact: true })).toBeVisible();
  await frame.getByRole("button", { name: "Close", exact: true }).click();

  await frame.getByRole("button", { name: "Filter", exact: true }).click();
  await frame.getByRole("button", { name: "Running", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(table.getByText("Refresh UI Core gallery", { exact: true })).toHaveCount(0);
  await expect(frame.getByRole("group", { name: "Selection actions" })).toHaveCount(0);
  await frame.getByRole("button", { name: "Clear status filter", exact: true }).click();
  await expect(frame.getByRole("group", { name: "Selection actions" })).toHaveCount(0);

  await frame.getByRole("button", { name: "Display settings", exact: true }).click();
  const display = frame.getByRole("dialog", { name: "Display settings" });
  const settings = (await display.getByText(/^Table display$/i).boundingBox())!;
  const columnSearch = display.getByRole("textbox", { name: "Search columns" });
  const columns = (await columnSearch.boundingBox())!;
  expect(columns.x).toBeGreaterThan(settings.x + settings.width);
  expect(columns.y).toBeLessThan(settings.y + settings.height);
  expect(settings.y).toBeLessThan(columns.y + columns.height);
  await columnSearch.fill("status");
  await expect(display.getByRole("button", { name: "Owner", exact: true })).toHaveCount(0);
  await columnSearch.press("Escape");
  await expect(display.getByRole("button", { name: "Owner", exact: true })).toBeVisible();
  const statusVisibility = frame.getByRole("button", { name: "Status", exact: true, pressed: true });
  await statusVisibility.click();
  await expect(table.getByRole("columnheader", { name: /Status/ })).toHaveCount(0);
  await frame.getByRole("button", { name: "Status", exact: true, pressed: false }).click();
  await expect(table.getByRole("columnheader", { name: /Status/ })).toHaveCount(1);

  await frame.getByRole("button", { name: "Reorder Status column", exact: true }).press("Alt+ArrowUp");
  await expect(table.getByRole("row").first().getByRole("columnheader")).toHaveText(
    ["", "Change", "Status", "Owner", "Due", ""],
    { useInnerText: true },
  );
  await page.keyboard.press("Escape");

  const dueOptions = table.getByRole("button", { name: "Due column options", exact: true });
  const dueHeader = table.getByRole("columnheader", { name: /Due/ });
  await dueHeader.getByText("Due", { exact: true }).click();
  await expect(dueHeader).not.toHaveAttribute("aria-sort");
  const ownerHeader = table.getByRole("columnheader", { name: /Owner/ });
  await ownerHeader.locator("[draggable]").dragTo(dueOptions);
  await expect(table.getByRole("row").first().getByRole("columnheader")).toHaveText(
    ["", "Change", "Status", "Due", "Owner", ""],
    { useInnerText: true },
  );
  await dueOptions.click();
  await frame.getByRole("menuitemradio", { name: "Sort descending", exact: true }).click();
  await expect(dueHeader).toHaveAttribute("aria-sort", "descending");
  await expect(table.getByRole("row").nth(1).getByText("Wednesday", { exact: true })).toBeVisible();
  await dueOptions.click();
  await expect(frame.getByRole("menuitemradio", { name: "Sort descending", exact: true, checked: true })).toBeVisible();
  await frame.getByRole("menuitem", { name: "Clear sort", exact: true }).click();
  await expect(dueHeader).not.toHaveAttribute("aria-sort");
});

test("clicking the padded edge of a group header collapses its rows", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#DataTable`);
  const table = frame.getByRole("table", { name: "Release changes", exact: true });
  await frame.getByRole("button", { name: "Display settings", exact: true }).click();
  await frame.getByRole("combobox", { name: "Grouping", exact: true }).click();
  await frame.getByRole("option", { name: "Status", exact: true }).click();
  await page.keyboard.press("Escape");

  const group = table.getByRole("button", { name: /^Ready ·/, expanded: true });
  const cell = group.locator("xpath=..");
  await cell.click({ position: { x: 2, y: 12 } });
  await expect(table.getByRole("button", { name: /^Ready ·/, expanded: false })).toBeVisible();
  await expect(table.getByRole("button", { name: "Edit Refresh foundations gallery", exact: true })).toHaveCount(0);
});

test("input density changes control height within the active theme", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#ComponentGallery`);
  const heights = await Promise.all(
    ["2XS", "XS", "SM", "MD", "LG"].map((size) =>
      frame.getByRole("textbox", { name: `${size} input`, exact: true }).evaluate((input) => {
        return input.getBoundingClientRect().height;
      }),
    ),
  );
  expect(new Set(heights).size).toBe(5);
  expect(heights).toEqual(heights.toSorted((left, right) => left - right));
});

test("saved views keep focus after a keyboard reorder and support pointer reordering", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#EditableViews`);
  const list = frame.getByRole("tablist", { name: "Saved views" });
  const all = list.getByRole("tab", { name: "All", exact: true });
  const active = list.getByRole("tab", { name: "Active", exact: true });
  await all.press("Alt+ArrowRight");
  await expect(list.getByRole("tab").first()).toHaveText("Active");
  await expect(all).toBeFocused();
  await all.dragTo(active, { targetPosition: { x: 2, y: 8 } });
  await expect(list.getByRole("tab").first()).toHaveText("All");
  await expect(all).toHaveAttribute("aria-selected", "true");
});

test("view actions target the tab that opens the context menu", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#EditableViews`);
  const all = frame.getByRole("tab", { name: "All", exact: true });
  const active = frame.getByRole("tab", { name: "Active", exact: true });
  await active.click({ button: "right" });
  await frame.getByRole("menuitem", { name: "Rename", exact: true }).click();
  const field = frame.getByRole("textbox", { name: "View name" });
  await expect(field).toBeFocused();
  await field.fill("Working");
  await field.press("Enter");
  const working = frame.getByRole("tab", { name: "Working", exact: true });
  await expect(working).toBeFocused();
  await expect(all).toHaveAttribute("aria-selected", "true");
  await working.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = frame.getByRole("tab", { name: "Working copy" });
  await expect(copy).toHaveAttribute("aria-selected", "true");
  await working.click({ button: "right" });
  await frame.getByRole("menuitem", { name: "Delete view" }).click();
  await expect(working).toHaveCount(0);
  await expect(copy).toBeFocused();
  await copy.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Delete view" }).click();
  await expect(all).toBeFocused();
  await all.press("Shift+F10");
  await expect(frame.getByRole("menuitem", { name: "Delete view" })).toBeDisabled();
});
