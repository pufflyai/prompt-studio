import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: selection changes must preserve focus, range selection, and sibling moves.
test("tree rows retain selection and keyboard moves after changing the active row", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/tree-list.canvas.tsx#Outliner",
    "Controlled authoring rows",
  );
  const title = frame.getByRole("option", { name: "Title", exact: true });
  const artwork = frame.getByRole("option", { name: "Artwork", exact: true });
  await title.click();
  await artwork.click({ modifiers: ["Shift"] });
  await expect(title).toHaveAttribute("aria-selected", "true");
  await expect(artwork).toHaveAttribute("aria-selected", "true");
  await expect(frame.getByRole("status")).toHaveText("Selected: title, artwork");
  await artwork.press("Space");
  await expect(title).toHaveAttribute("aria-selected", "false");
  await expect(frame.getByRole("status")).toHaveText("Selected: artwork");
  await artwork.press("Alt+ArrowUp");
  await expect(frame.getByRole("option").first()).toHaveAttribute("data-tree-list-node-id", "artwork");
  await expect(artwork).toBeFocused();
});

test("virtual tree selection follows keyboard focus to a row outside the viewport", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/tree-list.canvas.tsx#Outliner",
    "Virtual range selection",
  );
  const first = frame.getByRole("option", { name: "Layer 0", exact: true });
  await first.click();
  await first.press("Shift+ArrowDown");
  const second = frame.getByRole("option", { name: "Layer 1", exact: true });
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await second.press("End");
  const last = frame.getByRole("option", { name: "Layer 59", exact: true });
  await expect(last).toBeFocused();
  await last.press("Space");
  await expect(frame.getByRole("status")).toHaveText("Selected: row-59");
});

test("dragging selected tree rows makes room for the entire selection", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/tree-list.canvas.tsx#Keyboard",
    "Selection moves",
  );
  const row = (id: string) => frame.getByRole("option", { name: `Layer ${id}`, exact: true });
  const source = row("b").locator('xpath=ancestor::*[@draggable="true"][1]');
  const target = row("d");
  const before = (await target.boundingBox())!;
  const transfer = await source.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent("dragstart", { dataTransfer: transfer });
  const point = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { clientX: rect.left + 10, clientY: rect.bottom - 2 };
  });
  await target.dispatchEvent("dragover", { ...point, dataTransfer: transfer });
  await expect.poll(async () => (await target.boundingBox())!.y).toBeLessThan(before.y - before.height * 1.5);
  await expect(frame.locator("[data-drop-placeholder]")).toHaveText(["Layer b", "Layer c"]);
  await target.dispatchEvent("drop", { ...point, dataTransfer: transfer });
  await expect(frame.getByRole("option")).toHaveText(["Layer a", "Layer d", "Layer b", "Layer c"]);
});
