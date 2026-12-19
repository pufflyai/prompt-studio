import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: the chat composer re-renders on every streamed session event. A closed menu that keeps
// its rows mounted re-renders every workspace or model each time and stalls typing.
test("a closed searchable menu keeps its rows out of the page", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/overlays.canvas.tsx#SearchableMenu",
  );
  const rows = preview.getByRole("menuitem", { name: /^(main|feature\/searchable-menu-\d+)$/, includeHidden: true });
  await expect(preview.getByRole("button", { name: "Select branch", exact: true })).toBeVisible();
  await expect(rows).toHaveCount(0);

  await preview.getByRole("button", { name: "Select branch", exact: true }).click();
  await expect(preview.getByRole("menuitem", { name: "main", exact: true })).toBeVisible();

  await preview.getByRole("menu").press("Escape");
  await expect(preview.getByRole("menu")).toBeHidden();
  await expect(rows).toHaveCount(0);
});
