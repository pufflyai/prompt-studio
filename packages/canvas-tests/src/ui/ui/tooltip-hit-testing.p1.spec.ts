import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: a noninteractive tooltip must not block an essential action beneath its floating layer.
test("a noninteractive tooltip allows a nearby action underneath its positioner", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/primitives/tooltip.canvas.tsx#Default",
    "Pointer through",
  );
  await expect(preview.getByRole("tooltip")).toBeVisible();
  await preview.getByRole("button", { name: "Nearby action", exact: true }).click();
  await expect(preview.getByRole("button", { name: "Action completed", exact: true })).toBeVisible();
});

test("an interactive tooltip retains its own action", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/primitives/tooltip.canvas.tsx#Default",
    "Interactive",
  );
  await preview.getByRole("button", { name: "Tooltip action", exact: true }).click();
  await expect(preview.getByRole("button", { name: "Tooltip action completed", exact: true })).toBeVisible();
});

test("a header tooltip stays visible without making the embedded header scroll", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/primitives/tooltip.canvas.tsx#CompactHeader",
  );
  await preview.owner().evaluate((element) => element.style.setProperty("height", "40px", "important"));
  const body = preview.locator("body");
  await body.evaluate((element) => {
    // Match the scrollable document used by extension webviews.
    element.style.height = "100dvh";
    element.style.overflowY = "auto";
  });
  await expect.poll(() => body.evaluate((element) => element.scrollHeight)).toBe(40);
  await preview.getByRole("button", { name: "Refresh", exact: true }).hover();
  const tooltip = preview.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect
    .poll(() =>
      tooltip.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        const { body, defaultView } = element.ownerDocument;
        return { fits: top >= 0 && bottom <= defaultView!.innerHeight, height: body.scrollHeight };
      }),
    )
    .toEqual({ fits: true, height: 40 });
});
