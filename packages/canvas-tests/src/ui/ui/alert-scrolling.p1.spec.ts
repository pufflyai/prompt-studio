import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: an inline notice must not block reading the surrounding document.
test("scrolling over alerts continues through the article", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/primitives/alert.canvas.tsx#Actions",
    "Page scrolling",
  );
  const article = preview.getByRole("region", { name: "Article", exact: true });
  const notices = preview.locator(".pstdio-alert");
  const short = notices.filter({ hasText: "Preview notice" });
  const long = notices.filter({ hasText: "Import details" }).locator("[data-alert-viewport]");
  const scrollTop = () => article.evaluate((element) => element.scrollTop);

  await short.hover();
  await page.mouse.wheel(0, 80);
  await expect.poll(scrollTop).toBeGreaterThan(0);

  await article.evaluate((element) => {
    element.scrollTop = 0;
  });
  await long.hover();
  await page.mouse.wheel(0, 80);
  await expect.poll(() => long.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await scrollTop()).toBe(0);

  await long.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  // Chromium groups rapid wheel events. Start a fresh gesture when checking the boundary.
  await expect
    .poll(
      async () => {
        await article.hover({ position: { x: 8, y: 8 } });
        await long.hover();
        await page.mouse.wheel(0, 80);
        return scrollTop();
      },
      { intervals: [300, 500] },
    )
    .toBeGreaterThan(0);
});
