import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const recipes = "packages/ui-core/examples/gallery/recipes";

test("media timeline scrubs, plays, toggles tracks, and edits clip timing", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/timeline.canvas.tsx#Timeline`);
  const slider = frame.getByRole("slider", { name: "Playhead" });
  await expect(slider).toHaveValue("120");
  await frame.getByRole("button", { name: "Back to start" }).click();
  await expect(slider).toHaveValue("0");
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("1");
  await frame.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(1);
  await frame.getByRole("button", { name: "Pause" }).click();
  await frame.getByRole("button", { name: "Hide V1" }).click();
  await expect(frame.getByRole("figure", { name: "Video preview" })).toContainText("No signal");
  await expect(frame.getByRole("button", { name: "Hide V1" })).toHaveAttribute("aria-pressed", "true");
  await frame.getByRole("button", { name: "Hide V1" }).click();
  const clip = frame.getByLabel("Title card, 00:01:00 to 00:05:00", { exact: true });
  await clip.press("ArrowRight");
  await expect(frame.getByLabel("Title card, 00:01:01 to 00:05:01", { exact: true })).toBeVisible();
  const moved = frame.getByLabel("Title card, 00:01:01 to 00:05:01", { exact: true });
  const box = (await moved.boundingBox())!;
  const lane = (await frame.getByRole("group", { name: "V2", exact: true }).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + lane.width / 10, y, { steps: 8 });
  await page.mouse.up();
  await expect(frame.getByLabel(/^Title card, 00:03:/)).toBeVisible();
});

test("browser modal pads its scrollable results on both axes", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/browser-modal.canvas.tsx#Commands`);
  await frame.getByRole("button", { name: "Browse resources" }).click();
  const list = frame.getByRole("dialog").locator('[data-slot="command-list"]');
  for (const property of ["paddingInlineStart", "paddingBlockStart"] as const) {
    expect(
      await list.evaluate((element, prop) => parseFloat(getComputedStyle(element)[prop]), property),
    ).toBeGreaterThan(0);
  }
});

test("selecting a position leaves the timeline ruler unoutlined", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/timeline.canvas.tsx#Timeline`);
  const ruler = frame.locator(".pstdio-media-ruler");
  await ruler.click({ position: { x: 120, y: 12 } });
  await expect(frame.getByRole("slider", { name: "Playhead" })).toBeFocused();
  await expect(ruler).toHaveCSS("outline-style", "none");
});
