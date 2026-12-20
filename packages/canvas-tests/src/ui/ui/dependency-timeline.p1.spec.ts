import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("a shrinking milestone keeps the original drop area through release", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/layout.canvas.tsx#DependencyTimeline",
    "Release plan",
  );
  const source = frame.locator('[data-timeline-item="preview"]').getByTestId("renderer-card");
  const last = frame.locator('[data-timeline-section="launch"]');
  const surface = last.locator("..");
  const original = (await last.boundingBox())!;
  const point = await last.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { clientX: rect.right - 10, clientY: rect.bottom - 10 };
  });
  const dataTransfer = await source.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent("dragstart", { dataTransfer });
  await last.dispatchEvent("dragover", { ...point, dataTransfer });
  await expect(frame.locator('[data-drop-milestone="launch"]')).toBeVisible();
  await expect.poll(async () => (await last.boundingBox())!.y).toBeLessThan(original.y - 10);
  await surface.dispatchEvent("dragover", { ...point, dataTransfer });
  await surface.dispatchEvent("drop", { ...point, dataTransfer });
  await expect(frame.locator("[data-drop-milestone]")).toHaveCount(0);
  await expect.poll(async () => (await source.boundingBox())!.y).toBeGreaterThan((await last.boundingBox())!.y);
});
