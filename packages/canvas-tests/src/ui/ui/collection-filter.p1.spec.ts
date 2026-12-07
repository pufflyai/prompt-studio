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
