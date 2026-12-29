import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { exerciseBoardPeers } from "../helpers/board-live-peer";
import { folderProjectInput } from "../helpers/folder-project";
import { preparePackagedExtensionSource } from "../packaged/packaged-extension-source";

test("an installed board keeps edits local until drop and remains usable without live access", async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(150000);
  const parent = process.env.E2E_FIXTURE_ROOT ?? tmpdir();
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "live-board-"));
  let projectId: string | undefined;
  try {
    const sourcePath = await preparePackagedExtensionSource(root, join(import.meta.dirname, "../fixtures/live-board"), {
      install: true,
    });
    const created = await request.post(`${baseURL}/v1/projects`, {
      data: folderProjectInput({ name: "Live board" }, root),
    });
    expect(created.ok(), await created.text()).toBe(true);
    const project = (await created.json()) as { id: string };
    projectId = project.id;
    const extensionId = "example.live-board";
    const name = "live-board";
    const enabled = await request.post(`${baseURL}/v1/projects/${projectId}/extensions/installed/${name}/enable`, {
      data: {
        displayName: "Shared board",
        extensionId,
        manifest: { id: extensionId, name },
        name,
        sourceHash: "live-board-test",
        sourceKind: "local_path",
        sourcePath,
        sourceRef: null,
        version: "1.0.0",
      },
    });
    expect(enabled.ok(), await enabled.text()).toBe(true);
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    const uri = `pstdio://extension-resource/board/shared?extensionId=${extensionId}&projectId=${projectId}`;
    await page.goto(
      `/projects/${projectId}/extensions/${extensionId}/boards/shared?resource=${encodeURIComponent(uri)}`,
    );
    const view = page.frameLocator('iframe[title="Shared board"]:visible');
    const card = view.getByRole("button", { name: "Review card" });
    await expect(card).toBeVisible({ timeout: 30000 });
    await view.getByRole("button", { name: "Join live", exact: true }).press("Enter");
    await view.getByRole("button", { name: "Join live view" }).click();
    await expect(view.getByText(/keep editing/)).toBeVisible();
    await view.getByRole("button", { name: "Leave live view" }).click();
    await page.keyboard.press("Escape");
    const start = await card.boundingBox();
    if (!start) throw new Error("Missing card bounds");
    const drag = async () => {
      await page.mouse.move(start.x + 40, start.y + 40);
      await page.mouse.down();
      await page.mouse.move(start.x + 90, start.y + 70, { steps: 5 });
      await expect(card).toHaveCSS("left", "150px");
    };
    await drag();
    for (const type of ["pointermove", "pointerup", "pointercancel", "lostpointercapture"]) {
      await card.dispatchEvent(type, { pointerId: 99, pointerType: "touch", clientX: 20, clientY: 20 });
    }
    await expect(card).toHaveCSS("left", "150px");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(card).toHaveCSS("left", "100px");
    const route = "**/extensions/commands/example.live-board.command.save/execute";
    await page.route(route, (request) => request.abort(), { times: 1 });
    await drag();
    await page.mouse.up();
    await expect(view.getByText("Save refused", { exact: true })).toBeVisible();
    await expect(card).toHaveCSS("left", "100px");
    let saving = false;
    const release = Promise.withResolvers<void>();
    await page.route(
      route,
      async (route) => {
        saving = true;
        await release.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await drag();
    await page.mouse.up();
    try {
      await expect.poll(() => saving).toBe(true);
      await expect(view.getByText("Saving", { exact: true })).toBeVisible();
      await expect(card).toHaveCSS("transition-duration", "0s");
      await expect(card).toHaveCSS("left", "150px");
    } finally {
      release.resolve();
    }
    await expect(view.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(card).toHaveCSS("left", "150px");
    await exerciseBoardPeers(page, "Shared board");
  } finally {
    if (projectId) await request.delete(`${baseURL}/v1/projects/${projectId}`);
    rmSync(root, { recursive: true, force: true });
  }
});
