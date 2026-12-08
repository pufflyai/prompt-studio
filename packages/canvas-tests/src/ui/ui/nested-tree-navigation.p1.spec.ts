import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("nested tree keeps keyboard focus in the visible level when entering and returning", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui-core/examples/gallery/component-gallery.canvas.tsx#TreeNavigation",
  );
  const navigation = frame.getByRole("navigation", { name: "Settings", exact: true });
  const item = (name: string) => navigation.getByRole("treeitem", { name, exact: true });

  await item("Project settings").press("Enter");
  await expect(item("Appearance")).toBeFocused();
  await expect(item("Appearance")).toBeInViewport();
  await expect(navigation.getByRole("tree")).toHaveCount(1);

  await item("Integrations").press("Enter");
  await expect(item("GitHub")).toBeFocused();
  await expect(item("Slack")).toBeDisabled();
  await item("GitHub").press("Enter");
  await expect(item("GitHub")).toHaveAttribute("aria-selected", "true");

  await item("GitHub").press("Escape");
  await expect(item("Integrations")).toBeFocused();
  await navigation.getByRole("button", { name: "Back to Settings", exact: true }).click();
  await expect(item("Project settings")).toBeFocused();
  await expect(item("Project settings")).toBeInViewport();
});
