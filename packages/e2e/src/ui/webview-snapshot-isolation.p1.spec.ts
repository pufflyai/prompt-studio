import { expect, test } from "@playwright/test";
import { renderPaintSnapshot } from "pstdio-extensions/bridge/contract";

test("cached snapshot text paints in an opaque sandbox with no active elements or network loads", async ({ page }) => {
  const html = renderPaintSnapshot({
    generation: "capture",
    useful: true,
    fresh: true,
    width: 800,
    height: 600,
    rects: [
      {
        x: 0,
        y: 0,
        width: 400,
        height: 40,
        text: "Previous useful content",
        color: "rgb(10, 20, 30)",
        background: "rgb(255, 255, 255)",
        fontSize: 14,
        fontWeight: 400,
      },
    ],
  });
  expect(html).not.toBeNull();
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.setContent('<iframe title="Previous view content" sandbox="" referrerpolicy="no-referrer"></iframe>');
  await page.locator("iframe").evaluate((element, source) => {
    (element as HTMLIFrameElement).srcdoc = source!;
  }, html);
  const frame = page.frameLocator("iframe");
  await expect(frame.getByText("Previous useful content")).toBeVisible();
  await expect(frame.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    "content",
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  );
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "");
  await expect(frame.locator("script, img, link, a, form, object, embed")).toHaveCount(0);
  expect(requests).toEqual([]);
});
