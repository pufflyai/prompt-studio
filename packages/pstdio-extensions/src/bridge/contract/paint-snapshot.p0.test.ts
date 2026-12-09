import { expect, test } from "bun:test";
import { renderPaintSnapshot } from "./paint-snapshot";

const snapshot = () => ({
  width: 800,
  height: 600,
  fresh: true,
  useful: true,
  generation: "capture",
  rects: [
    {
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      text: "<markup> & text",
      color: "rgb(10, 20, 30)",
      background: "transparent",
      fontSize: 14,
      fontWeight: 400,
    },
  ],
});
test("snapshot markup escapes text and has no script, navigation or resource elements", () => {
  const html = renderPaintSnapshot(snapshot())!;
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("&lt;markup&gt; &amp; text");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("href=");
});
test("invalid colors, geometry and oversized payloads are rejected before creating HTML", () => {
  const invalid = snapshot();
  invalid.rects[0]!.background = "untrusted-css-value";
  expect(renderPaintSnapshot(invalid)).toBeNull();
  expect(renderPaintSnapshot({ ...snapshot(), width: Number.NaN })).toBeNull();
  expect(renderPaintSnapshot({ ...snapshot(), rects: Array(1001).fill(snapshot().rects[0]) })).toBeNull();
  const large = snapshot();
  large.rects[0]!.text = "x".repeat(128 * 1024 + 1);
  expect(renderPaintSnapshot(large)).toBeNull();
});
