import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: a long load error must not cover the page or push its recovery actions out of reach.
test("a long extension error scrolls inside its popover and keeps its actions visible", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pst-dashboard/src/modules/extensions/components/extensions-panel.canvas.tsx#FailedWithLongError",
  );
  await preview.getByTestId("extension-health-trigger").press("Enter");
  const popover = preview.getByTestId("extension-health-popover");
  const copy = popover.getByTestId("extension-copy-error");
  await expect(copy).toBeInViewport({ ratio: 0.99 });
  const upgrade = popover.getByTestId("extension-health-upgrade");
  await expect(upgrade).toBeInViewport({ ratio: 0.99 });
  await expect(upgrade).toBeFocused();

  const viewport = popover
    .locator("[data-scope='scroll-area'][data-part='viewport']")
    .filter({ hasText: "Extension webviews cannot activate" });
  await upgrade.press("Shift+Tab");
  await expect(viewport).toBeFocused();
  expect(await viewport.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100);
  await viewport.press("End");
  await expect
    .poll(() => viewport.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop))
    .toBeLessThanOrEqual(1);
  await expect(copy).toBeInViewport({ ratio: 0.99 });

  // Every edge of the message stays within the popover at full scroll.
  const popoverBox = (await popover.boundingBox())!;
  const viewportBox = (await viewport.boundingBox())!;
  expect(viewportBox.y).toBeGreaterThanOrEqual(popoverBox.y);
  expect(viewportBox.y + viewportBox.height).toBeLessThanOrEqual(popoverBox.y + popoverBox.height);
});

// Critical: opening the popover from the keyboard must land on its recovery action, not outside it.
test("a short extension error opens from the keyboard with Copy error focused", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pst-dashboard/src/modules/extensions/components/extensions-panel.canvas.tsx#FailedLocalExtension",
  );
  await preview.getByTestId("extension-health-trigger").press("Enter");
  await expect(preview.getByTestId("extension-health-popover").getByTestId("extension-copy-error")).toBeFocused();
});

// Critical: without actions, the message is the only stop, so it must take focus to be scrollable.
test("an extension warning without actions opens from the keyboard with its message focused", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pst-dashboard/src/modules/extensions/components/extensions-panel.canvas.tsx#LongHarnessReason",
  );
  await preview.getByTestId("extension-health-trigger").press("Enter");
  await expect(
    preview.getByTestId("extension-health-popover").locator("[data-scope='scroll-area'][data-part='viewport']"),
  ).toBeFocused();
});
