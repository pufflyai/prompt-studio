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
  // An MP4 free-space box takes the recording past the JSON preview limit.
  const padding = Buffer.alloc(1024 * 1024);
  padding.writeUInt32BE(padding.length);
  padding.write("free", 4);
  const root = mkdtempSync(join(tmpdir(), "pstdio-video-"));
  writeFileSync(join(root, "Demo #1.MP4"), Buffer.concat([Buffer.from(sample), padding]));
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
    await select("Demo #1.MP4");
    const player = page.locator("video:visible");
    await expect(player).toBeVisible();
    await expect.poll(() => player.evaluate((video) => (video as HTMLVideoElement).readyState)).toBeGreaterThan(0);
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
    await select("note.txt");
    await expectWorkspaceDocument(page, "note.txt");
  } finally {
    await request.delete(`/v1/projects/${project.id}`);
    rmSync(root, { recursive: true, force: true });
  }
});
