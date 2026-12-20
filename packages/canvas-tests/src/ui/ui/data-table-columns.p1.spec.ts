import { expect, type Locator, type Page, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const overview = "packages/ui/examples/gallery/gallery/data-table.canvas.tsx#Overview";
const displays = "packages/ui/examples/gallery/gallery/data-table.canvas.tsx#DisplaySettings";

async function resizeColumn(page: Page, handle: Locator, delta: number) {
  await handle.hover();
  const bounds = await handle.boundingBox();
  if (!bounds) throw new Error("Column resize handle is missing");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta, y, { steps: 8 });
  await page.mouse.up();
}

// Full-width tables must not ignore a resize or leave body cells under the wrong header.
test("full-width table resizes its last column and moves the matching cells and statistics", async ({ page }) => {
  const preview = await openCanvasPreview(page, displays, "Enable statistics");
  const table = preview.getByRole("table");
  const headers = table.locator("thead tr").first().locator("th[data-column-id]");
  const amount = headers.and(table.locator('[data-column-id="Amount"]'));
  const before = await amount.evaluate((header) => header.getBoundingClientRect().width);
  // Shrink the fill column so the change is observable even when it starts at the viewport edge.
  await resizeColumn(page, amount.getByRole("button", { name: "Resize Amount column" }), -100);
  await expect.poll(() => amount.evaluate((header) => header.getBoundingClientRect().width)).toBeLessThan(before - 50);
  const resizedWidth = await amount.evaluate((header) => header.getBoundingClientRect().width);

  await preview.getByRole("button", { name: "Display settings" }).click();
  await preview.getByText("Statistics", { exact: true }).click();
  await preview.getByRole("button", { name: "Display settings" }).click();
  await amount.getByText("Amount", { exact: true }).dragTo(table.getByText("Name", { exact: true }), { steps: 12 });
  await expect
    .poll(() => headers.evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-column-id"))))
    .toEqual(["rowIndex", "Amount", "Name"]);
  await expect(table.locator("thead tr").nth(1).locator("th").nth(1)).toHaveAttribute("data-column-id", "Amount");
  await expect(table.getByRole("row").nth(2).getByRole("cell").nth(1)).toHaveText("1");
  await expect
    .poll(() => amount.evaluate((header) => header.getBoundingClientRect().width))
    .toBeCloseTo(resizedWidth, 0);
});

test("editable table moves column data using the keyboard and keeps its resize after a move", async ({ page }) => {
  const preview = await openCanvasPreview(page, overview, "Edit mode");
  const table = preview.getByRole("table");
  const name = table.locator('thead th[data-column-id="name"]');
  const resize = name.getByRole("button", { name: "Resize Name column" });
  const before = await name.evaluate((header) => header.getBoundingClientRect().width);
  await resizeColumn(page, resize, 80);
  await expect.poll(() => name.evaluate((header) => header.getBoundingClientRect().width)).toBeGreaterThan(before + 40);
  const resized = await name.evaluate((header) => header.getBoundingClientRect().width);

  await name.press("Space");
  await expect(name).toHaveAttribute("data-column-drop-target", "true");
  // The keyboard sensor attaches its keydown listener on the next task in the preview frame.
  await name.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  await page.keyboard.press("ArrowRight");
  await expect(table.getByRole("columnheader", { name: "Role", exact: true })).toHaveAttribute(
    "data-column-drop-target",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(table.locator("thead th[data-data-column]").first()).toHaveAttribute("data-column-id", "role");
  await expect(table.locator('tbody td[data-column-id="name"]').first()).toHaveText("Avery Chen");
  await expect.poll(() => name.evaluate((header) => header.getBoundingClientRect().width)).toBeCloseTo(resized, 0);
  await resize.press("ArrowRight");
  await expect.poll(() => name.evaluate((header) => header.getBoundingClientRect().width)).toBeCloseTo(resized + 10, 0);
  await resize.press("Home");
  await expect.poll(() => name.evaluate((header) => header.getBoundingClientRect().width)).toBeCloseTo(before, 0);
});

test("reordering a Markdown table preserves its row display settings", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-messages.canvas.tsx#DataTableNode",
    "Independent table views",
  );
  const editor = preview.getByTestId("markdown-table-node").filter({ hasText: "Editor table" });
  const settings = editor.getByRole("button", { name: "Display settings" });
  await settings.click();
  const wrapping = preview.getByRole("switch", { name: "Wrap rows" });
  await expect(wrapping).toBeVisible();
  await expect(wrapping).not.toBeChecked();
  await wrapping.press("Space");
  await expect(wrapping).toBeChecked();
  await settings.click();

  const task = editor.getByRole("columnheader", { name: "Task", exact: true });
  const details = editor.getByRole("columnheader", { name: "Details", exact: true });
  await task.dragTo(details, { steps: 12 });
  await expect(editor.locator("thead th[data-data-column]").first()).toHaveText("Details");

  await expect(editor.getByRole("cell", { name: "Editor table" })).toHaveCSS("vertical-align", "top");
});

test("choosing the active sort again restores the original row order", async ({ page }) => {
  const preview = await openCanvasPreview(page, displays, "Enable statistics");
  const table = preview.getByRole("table");
  const amount = table.getByRole("columnheader", { name: "Amount", exact: true });
  const firstAmount = table.locator("tbody tr").first().locator('[data-column-id="Amount"]');

  await amount.getByRole("button", { name: "Column options" }).click();
  await preview.getByText("Sort descending", { exact: true }).click({ timeout: 5000 });
  await expect(firstAmount).toHaveText("24");
  await amount.getByRole("button", { name: "Sorted desc" }).click();
  await preview.getByText("Sort descending", { exact: true }).click({ timeout: 5000 });
  await expect(firstAmount).toHaveText("1");

  await amount.getByRole("button", { name: "Column options" }).click();
  await preview.getByText("Sort descending", { exact: true }).click({ timeout: 5000 });
  await expect(firstAmount).toHaveText("24");
  await preview.getByRole("button", { name: "Display settings" }).click();
  // Choosing the checked direction again keeps the sort; only Ordering clears it.
  const direction = preview.getByRole("button", { name: "Sort direction", exact: true });
  const checkedDirection = (await direction.innerText()).trim();
  await direction.click();
  await preview.getByRole("menu").getByText(checkedDirection, { exact: true }).click({ timeout: 5000 });
  await expect(firstAmount).toHaveText("24");
  await expect(direction).toBeVisible();
  await preview.getByRole("button", { name: "Ordering", exact: true }).click();
  await preview.getByRole("menu").getByText("Amount", { exact: true }).click({ timeout: 5000 });
  await expect(firstAmount).toHaveText("1");
});

// Menus render in a portal, but React still bubbles their pointer events through the header.
test("pressing and moving on a header menu item selects it instead of dragging the column", async ({ page }) => {
  const preview = await openCanvasPreview(page, displays, "Enable statistics");
  const table = preview.getByRole("table");
  const headers = table.locator("thead tr").first().locator("th[data-column-id]");
  const amount = table.getByRole("columnheader", { name: "Amount", exact: true });
  const firstAmount = table.locator("tbody tr").first().locator('[data-column-id="Amount"]');

  await amount.getByRole("button", { name: "Column options" }).click();
  const item = preview.getByText("Sort descending", { exact: true });
  const bounds = await item.boundingBox();
  if (!bounds) throw new Error("Sort descending menu item is missing");
  await page.mouse.move(bounds.x + 8, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 40, bounds.y + bounds.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(firstAmount).toHaveText("24");
  await expect
    .poll(() => headers.evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-column-id"))))
    .toEqual(["rowIndex", "Name", "Amount"]);
});

test("resized widths survive a search that shows no rows", async ({ page }) => {
  const preview = await openCanvasPreview(page, displays, "Enable statistics");
  const table = preview.getByRole("table");
  const name = table.locator('thead th[data-column-id="Name"]');
  const before = await name.evaluate((header) => header.getBoundingClientRect().width);
  await resizeColumn(page, name.getByRole("button", { name: "Resize Name column" }), 80);
  await expect.poll(() => name.evaluate((header) => header.getBoundingClientRect().width)).toBeGreaterThan(before + 40);
  const resized = await name.evaluate((header) => header.getBoundingClientRect().width);

  await preview.getByRole("button", { name: "Search this view" }).click();
  const search = preview.getByRole("textbox", { name: "Search this view" });
  await search.fill("no row matches this");
  await expect(table).toBeHidden();
  await search.fill("");
  await expect.poll(() => name.evaluate((header) => header.getBoundingClientRect().width)).toBeCloseTo(resized, 0);
});
