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
  await truncated.hover();
  await expect(tooltip).toHaveText(label);
  await truncated.press("Escape");
  await expect(tooltip).toBeHidden();

  const short = frame.getByRole("option", { name: "Notes", exact: true });
  await short.focus();
  await short.press("ArrowDown");
  await expect(truncated).toBeFocused();
  await expect(tooltip).toHaveText(label);
  await truncated.press("ArrowUp");
  await expect(short).toBeFocused();
  await expect(tooltip).toBeHidden();
});
