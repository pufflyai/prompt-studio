import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the sidebar shows the full label only when it is truncated", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/tree-list.canvas.tsx#BranchNavigation",
  );
  const label = "A navigation title that is too long to fit in the sidebar";
  const truncated = frame.getByRole("option", { name: label, exact: true });
  const tooltip = frame.getByRole("tooltip");
  // The same tree row ID can exist in a retained panel without being the current tooltip anchor.
  await truncated.evaluate((row) => {
    const retained = row.ownerDocument.createElement("div");
    retained.id = row.id;
    retained.hidden = true;
    row.ownerDocument.body.prepend(retained);
  });
  await truncated.hover();
  await expect(tooltip).toHaveText(label);
  const rowBox = (await truncated.boundingBox())!;
  await expect.poll(async () => Math.abs((await tooltip.boundingBox())!.y - rowBox.y)).toBeLessThan(65);
  await truncated.press("Escape");
  await expect(tooltip).toBeHidden();

  const text = truncated.getByText(label, { exact: true });
  await text.evaluate((element) => {
    element.style.maxWidth = "0px";
  });
  await expect.poll(() => text.evaluate((element) => element.clientWidth)).toBe(0);
  const short = frame.getByRole("option", { name: "Notes", exact: true });
  await short.focus();
  await short.press("ArrowDown");
  await expect(truncated).toBeFocused();
  await expect(tooltip).toHaveText(label);
  await truncated.press("ArrowUp");
  await expect(short).toBeFocused();
  await expect(tooltip).toBeHidden();
});
