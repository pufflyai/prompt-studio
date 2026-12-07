import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: a preview opened from a specific thumbnail must keep its image order and return focus on Escape.
test("image preview opens at its thumbnail and navigates to adjacent images", async ({ page }) => {
  await page.route("https://invalid.example/missing.png", (route) => route.abort());
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/image-viewer/image-viewer.canvas.tsx#Thumbnails",
  );
  const trigger = preview.getByRole("button", { name: "View Trail shoe, front", exact: true });
  await trigger.press("Enter");
  const viewer = preview.getByRole("dialog", { name: "Image preview" });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("img", { name: "Trail shoe, front", exact: true })).toBeVisible();
  await expect(viewer.getByText("2 / 4", { exact: true })).toBeVisible();
  const next = viewer.getByRole("button", { name: "Next image", exact: true });
  await next.click();
  await expect(viewer.getByText("3 / 4", { exact: true })).toBeVisible();
  await next.click();
  await expect(viewer.getByText("Box could not be loaded", { exact: true })).toBeVisible();
  const previous = viewer.getByRole("button", { name: "Previous image", exact: true });
  await previous.click();
  await expect(viewer.getByText("3 / 4", { exact: true })).toBeVisible();
  await previous.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(trigger).toBeFocused();
});
