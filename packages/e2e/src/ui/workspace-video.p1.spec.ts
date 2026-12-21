import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { expectWorkspaceDocument, prepareDashboard } from "./helpers/workspace-files";

// Critical risk: a native player may render but be unable to request or seek workspace bytes.
test("plays, seeks and loops a large MP4 from the project folder", async ({ page, request }) => {
  const sample = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "teal";
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType: "video/mp4" });
    const recorded = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (event) => resolve(event.data);
    });
    recorder.start();
    for (let i = 0; i < 20; i++) {
      context.fillRect(i * 6, 10, 6, 60);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    recorder.stop();
    const data = await recorded;
    for (const track of stream.getTracks()) track.stop();
    return Array.from(new Uint8Array(await data.arrayBuffer()));
  });
  // Chromium records fragmented MP4. Keep the movie header at the front and put
  // playable frames after the gap. Drop the optional index with the old offsets.
  const movie = Buffer.from(sample);
  const fragment = movie.indexOf("moof") - 4;
  const index = movie.lastIndexOf("mfra") - 4;
  expect(fragment).toBeGreaterThan(0);
  const padding = Buffer.alloc(4 * 1024 * 1024);
  padding.writeUInt32BE(padding.length);
  padding.write("free", 4);
  const root = mkdtempSync(join(tmpdir(), "pstdio-video-"));
  writeFileSync(
    join(root, "Demo #1.MP4"),
    Buffer.concat([
      movie.subarray(0, fragment),
      padding,
      movie.subarray(fragment, index > fragment ? index : movie.length),
    ]),
  );
  writeFileSync(join(root, "broken.mp4"), "invalid");
  writeFileSync(join(root, "note.txt"), "Hello");
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Videos" }, root) });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  try {
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}`);
    await page.getByRole("option", { name: "Files", exact: true }).click();
    const tree = page.getByRole("region", { name: "Files", exact: true });
    const select = (name: string) => tree.locator(`[data-tree-list-node-id="${name}"]`).click();
    const media = "**/workspaces/*/media?path=Demo*";
    // Limit read-ahead to expose whether the browser can skip to the media fragment.
    await page.route(media, async (route) => {
      const headers = route.request().headers();
      const start = Number(headers.range?.split("=")[1]?.split("-")[0]);
      if (start < padding.length) headers.range = `bytes=${start}-${start + 65535}`;
      await route.continue({ headers });
    });
    let received = 0;
    const frameResponse = page.waitForResponse((response) => {
      if (!response.url().includes("/media?path=Demo")) return false;
      received += Number(response.headers()["content-length"]);
      const range = response.headers()["content-range"]?.match(/^bytes (\d+)-/);
      return response.status() === 206 && Number(range?.[1]) >= padding.length;
    });
    await select("Demo #1.MP4");
    const player = page.locator("video:visible");
    await expect(player).toBeVisible();
    await expect.poll(() => player.evaluate((video) => (video as HTMLVideoElement).readyState)).toBeGreaterThan(0);
    await frameResponse;
    expect(received).toBeLessThan(padding.length);
    await expect(player).toHaveJSProperty("paused", true);
    await expect(player).toHaveJSProperty("controls", true);
    await player.evaluate(async (element) => {
      const video = element as HTMLVideoElement;
      await video.play();
      video.pause();
      video.currentTime = 1;
    });
    await expect(player).toHaveJSProperty("seeking", false);
    await expect(player).toHaveJSProperty("currentTime", 1);
    const loop = page.getByText("Loop", { exact: true });
    await loop.click();
    await expect(player).toHaveJSProperty("loop", true);
    await player.evaluate((element) => (element as HTMLVideoElement).play());
    await expect.poll(() => player.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeLessThan(1);
    await loop.click();
    await expect(player).toHaveJSProperty("loop", false);
    await select("broken.mp4");
    await expect(page.getByRole("alert").filter({ visible: true })).toBeVisible();
    await expect(player).toHaveCount(0);
    // A previous secure runtime may have saved a credential at this same origin.
    await page.evaluate(() => localStorage.setItem("pstdio.browserSession", "video-fixture"));
    await select("Demo #1.MP4");
    await expect(player).toBeVisible();
    await expect(player).toHaveAttribute("src", /\/workspaces\/[^/]+\/media\?path=Demo/);
    await select("note.txt");
    await expectWorkspaceDocument(page, "note.txt");
    // A denied grant must still fail even when the direct route would play.
    await page.route(media, (route) => route.fulfill({ status: 401 }), { times: 1 });
    await select("Demo #1.MP4");
    const retry = page.getByRole("alert").getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    await expect(player).toHaveCount(0);
    // This isolated server runs without auth. Exercise the browser's authenticated
    // path with an expiring grant issuer, forwarding valid reads to the real endpoint.
    const grants = new Map<string, string>();
    await page.route(media, async (route) => {
      const req = route.request();
      if (req.method() !== "POST") return route.fallback();
      expect(req.headers().authorization).toBe("Bearer video-fixture");
      const grant = crypto.randomUUID();
      grants.set(grant, req.url());
      await route.fulfill({ json: { grant } });
    });
    await page.route("**/v1/workspace-media?grant=*", async (route) => {
      const req = route.request();
      const grant = new URL(req.url()).searchParams.get("grant")!;
      const url = grants.get(grant);
      if (!url) return route.fulfill({ status: 401 });
      await route.continue({ url });
    });
    await retry.click();
    const ready = () => player.evaluate((element) => (element as HTMLVideoElement).readyState);
    await expect.poll(ready).toBeGreaterThan(0);
    const original = await player.getAttribute("src");
    expect(original).toContain("/workspace-media?grant=");
    grants.clear();
    await player.evaluate((element) => (element as HTMLVideoElement).load());
    await page.getByRole("alert").getByRole("button", { name: "Retry" }).click();
    await expect.poll(ready).toBeGreaterThan(0);
    expect(await player.getAttribute("src")).not.toBe(original);
    expect(grants.size).toBe(1);
    await page.evaluate(() => localStorage.removeItem("pstdio.browserSession"));
    await select("note.txt");
    await expectWorkspaceDocument(page, "note.txt");
  } finally {
    await request.delete(`/v1/projects/${project.id}`);
    rmSync(root, { recursive: true, force: true });
  }
});
