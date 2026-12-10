import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { renderPaintSnapshot } from "pstdio-extensions/bridge/contract";

test("capture omits private state and text outside nested visible viewports", async ({ page }) => {
  const { stdout } = await promisify(execFile)("bun", [
    "build",
    resolve(import.meta.dirname, "../../../pstdio-extensions/src/bridge/guest/paint-snapshot.ts"),
    "--target=browser",
    "--format=esm",
  ]);
  const url = `data:text/javascript;base64,${Buffer.from(stdout).toString("base64")}`;
  await page.setContent(`<main id="capture">
    <p>Visible useful content</p>
    <input value="private input"><p data-private>Private text</p>
    <div style="opacity:0"><p>Invisible text</p></div>
    <div style="height:40px;overflow:hidden"><p>Clipped visible text</p>
      <p style="margin-top:100px">Offscreen nested text</p></div>
  </main>`);
  const snapshot = await page.evaluate(async (url) => {
    const { capturePaintSnapshot } = await import(url);
    return capturePaintSnapshot(document.querySelector("main")!, true, true, "capture");
  }, url);
  const text = snapshot.rects.map((rect: { text: string }) => rect.text).join(" ");
  expect(text).toContain("Visible useful content");
  expect(text).not.toMatch(/private input|Private text|Invisible text|Offscreen nested text/);
});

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
