import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: zoom enables drag without swallowing toolbar pointer events, and the diagram stays usable in fullscreen.
test("diagram controls support zoom, panning, and fullscreen", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/mermaid-renderer/mermaid-renderer.canvas.tsx#ReadOnly",
  );
  const surface = preview.getByTestId("mermaid-diagram-surface");
  const transform = preview.getByTestId("mermaid-diagram-transform");
  await expect(surface.getByRole("img", { name: "Mermaid diagram" })).toBeVisible();
  await expect(transform).toHaveAttribute("data-pan-enabled", "false");
  await surface.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(transform).toHaveAttribute("data-pan-enabled", "true");
  const bounds = await surface.boundingBox();
  if (!bounds) throw new Error("The diagram has no visible surface");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y + 16);
  await page.mouse.up();
  const offset = await transform.evaluate((element) => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f };
  });
  expect(offset.x).toBeGreaterThan(0);
  expect(offset.y).toBeGreaterThan(0);
  expect(offset.x / offset.y).toBeCloseTo(1.5, 1);
  await surface.getByRole("button", { name: "Open diagram", exact: true }).click();
  const fullscreen = preview.getByRole("dialog", { name: "Mermaid diagram", exact: true });
  await expect(fullscreen.getByRole("img", { name: "Mermaid diagram" })).toBeVisible();
  await expect(fullscreen.getByRole("button", { name: "Download as PNG" })).toBeEnabled();
  await fullscreen.getByRole("button", { name: "Close", exact: true }).press("Escape");
  await expect(fullscreen).toBeHidden();
});

test("diagram parse errors retain the invalid source", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/mermaid-renderer/mermaid-renderer.canvas.tsx#InvalidSyntax",
  );
  const error = preview.getByRole("alert");
  await expect(error).toContainText("Mermaid parse failed");
  await expect(error.locator("pre")).toHaveText(/\S/);
});
