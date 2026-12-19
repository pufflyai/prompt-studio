import { expect, test } from "bun:test";
import { apiFileDisplayUrl, safeApiFileBlob } from "./api-file-blob";

test("opens active attachment content as a download instead of a dashboard-origin document", async () => {
  for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml"]) {
    const blob = new Blob(["<script>localStorage.getItem('pstdio.browserSession')</script>"], { type });
    const safe = safeApiFileBlob(blob);
    expect(safe.type).toBe("application/octet-stream");
    expect(await safe.text()).toBe(await blob.text());
  }
});

test("keeps safe image previews and plain text readable", () => {
  for (const type of ["image/png", "image/jpeg", "image/gif", "image/vnd.microsoft.icon", "text/plain"]) {
    const blob = new Blob(["content"], { type });
    expect(safeApiFileBlob(blob).type).toBe(blob.type);
  }
});

test("shows SVG images through a data URL that cannot open as a dashboard-origin document", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="4" height="4"/></svg>';
  const url = await apiFileDisplayUrl(new Blob([svg], { type: "image/svg+xml" }));
  expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toBe(svg);
  expect((await apiFileDisplayUrl(new Blob(["<p>page</p>"], { type: "text/html" }))).startsWith("blob:")).toBe(true);
});
