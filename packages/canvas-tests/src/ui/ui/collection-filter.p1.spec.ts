import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("a scalar filter stays reachable near the edge of a short viewport", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/collection-view/collection-filter.canvas.tsx#Empty",
  );
  await preview.owner().evaluate((frame) => frame.style.setProperty("height", "500px", "important"));
  await preview.getByTestId("collection-filter").evaluate((root) => root.style.setProperty("margin-top", "200px"));

  await preview.getByRole("button", { name: "Filter", exact: true }).click();
  const picker = preview.getByTestId("filter-menu");
  await picker.getByRole("button", { name: "Title", exact: true }).click();
  await picker.getByRole("textbox", { name: "Value", exact: true }).fill("Ready to review");
  const apply = picker.getByRole("button", { name: "Apply filter", exact: true });
  await expect(apply).toBeInViewport({ ratio: 0.99 });
  await apply.click();
  await expect(preview.getByRole("group", { name: "Title filter", exact: true })).toBeVisible();
});

test("an advanced filter keeps its parent open while a nested option changes", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/collection-view/collection-filter.canvas.tsx#Advanced",
  );
  const edit = preview.getByRole("button", { name: "Edit advanced filter", exact: true });
  await edit.click();
  const picker = preview.getByRole("dialog", { name: "Advanced filter", exact: true });
  const conjunction = picker.getByRole("button", { name: "Conjunction", exact: true });
  await conjunction.click();
  await picker.getByText("And", { exact: true }).click();
  await expect(conjunction).toHaveText("And");
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(edit).toBeFocused();
});
