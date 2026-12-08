import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the foundation preview loads the packaged body and interface fonts", async ({ page }) => {
  const frame = await openCanvasPreview(page, "design/ui-core/theme.canvas.tsx#ThemeFoundation");
  const fonts = await frame.locator("body").evaluate(async (body) => {
    const set = body.ownerDocument.fonts;
    const faces = await Promise.all([set.load("400 16px Inter", "Body"), set.load("600 16px Onest", "Heading")]);
    return faces.map((family) => family.length > 0 && family.every((face) => face.status === "loaded"));
  });
  expect(fonts).toEqual([true, true]);
});

test("joined toolbar buttons keep rounded outside corners when the dropdown is hovered", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui-core/examples/gallery/component-gallery.canvas.tsx#ComponentGallery",
  );
  const toolbar = frame.getByRole("toolbar", { name: "Draft actions" });
  const trigger = toolbar.getByRole("button", { name: "Filter options", exact: true });
  await trigger.hover();
  const geometry = await trigger.evaluate((button) => {
    const outer = getComputedStyle(button.parentElement!);
    const inner = getComputedStyle(button);
    return {
      radius: parseFloat(outer.borderTopRightRadius) - parseFloat(outer.borderRightWidth),
      corners: [
        parseFloat(inner.borderTopLeftRadius),
        parseFloat(inner.borderTopRightRadius),
        parseFloat(inner.borderBottomRightRadius),
      ],
    };
  });
  expect(geometry.radius).toBeGreaterThan(0);
  expect(geometry.corners).toEqual([0, geometry.radius, geometry.radius]);
});
