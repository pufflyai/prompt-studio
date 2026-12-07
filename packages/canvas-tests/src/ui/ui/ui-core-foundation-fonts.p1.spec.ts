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
