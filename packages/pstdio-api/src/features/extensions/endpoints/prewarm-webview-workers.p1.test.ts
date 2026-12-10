import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAcceptedRevision } from "pstdio-extensions";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";

test("navigation prewarm starts a reusable backend and reports its memory without invoking commands", async () => {
  const root = mkdtempSync(join(tmpdir(), "navigation-prewarm-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = root;
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
  try {
    handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
    const response = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Navigation workers" })),
    });
    expect(response.status).toBe(201);
    const project = await response.json();
    const sourcePath = createTestExtensionSource({ root, name: "warm", displayName: "Warm", installName: "warm" });
    const starts = join(root, "starts.txt");
    writeFileSync(starts, "");
    writeFileSync(join(sourcePath, "view.ts"), "export default {};");
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(starts)}, process.pid + '\\n');
const view = {kind: 'view', id: 'tool'};
export default {
  commands: [{ id: 'read', ref: {kind: 'command', id: 'read'}, title: 'Read', run: () => { throw new Error('Prewarm must not invoke commands'); } }],
  views: [{ id: 'tool', title: 'Tool', ref: view, body: {kind: 'webview', entry: {kind: 'package-asset', path: './view.ts', baseUrl: import.meta.url}} }],
  placements: [{id: 'tool', ref: {kind: 'placement', id: 'tool'}, mode: {kind: 'mode', id: 'project', extensionId: 'pstdio'}, region: 'main', item: {kind: 'view', view, presence: 'open'}}],
  navigationItems: [{ id: 'tool', ref: {kind: 'navigation-item', id: 'tool'}, label: 'Tool', owner: {kind: 'mode', id: 'project', extensionId: 'pstdio'}, action: {kind: 'panel', panel: {kind: 'placement', id: 'tool'}} }],
};`,
    );
    await handle.deps.extensionService.enableInstalledSourceForProject({
      displayName: "Warm",
      extensionId: "test.warm",
      installName: "warm",
      manifest: { displayName: "Warm", id: "test.warm", name: "warm" },
      name: "warm",
      projectId: project.id,
      sourcePath,
    });
    const metadata = await handle.app.request(`/v1/projects/${project.id}/extensions/ui`);
    expect(metadata.status).toBe(200);
    const ui = await metadata.json();
    expect(ui.navigationItems, JSON.stringify(ui.diagnostics)).toHaveLength(1);
    expect(ui.views[0]?.body.kind).toBe("webview");
    expect(await readAcceptedRevision(sourcePath)).not.toBeNull();
    const prewarm = () => handle!.app.request(`/v1/projects/${project.id}/extensions/prewarm`, { method: "POST" });
    const first = await prewarm();
    expect(first.status, await first.clone().text()).toBe(200);
    expect(await first.json()).toMatchObject({ workers: 1 });
    const prepared = readFileSync(starts, "utf8");
    const second = await prewarm();
    expect(second.status).toBe(200);
    const cost = await second.json();
    expect(cost.workers).toBe(1);
    expect(cost.workerRssBytes).toBeGreaterThan(0);
    expect(Number.isFinite(cost.rssDelta)).toBe(true);
    expect(readFileSync(starts, "utf8")).toBe(prepared);
  } finally {
    await handle?.close();
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
    rmSync(root, { recursive: true, force: true });
  }
});
