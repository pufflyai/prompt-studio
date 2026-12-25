import { expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { historicalContributionId, legacyExtensionApi } from "pst-api-contracts/extension-host";
import * as extensions from "pst-extensions";
import { acceptPreparedRevision, prepareExtensionRevision } from "pst-extensions";
import { createWebviewUsage } from "./accepted-webview-output";
import { createExtensionWebviewBuildManager } from "./extension-webview-build-manager";
import type { ProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import {
  createApp,
  webviewAccess,
  webviewBasePath,
  webviewScope,
  writeExtension,
} from "./test-utils/webview-asset-app";
import { writeExtension as writeViews } from "./test-utils/webview-build-fixture";
import { updateWebviewFailure, webviewFailures } from "./webview-failures";

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "webview-entry-reuse-"));
  const sourcePath = join(root, "source");
  const cacheRoot = join(root, "cache");
  writeExtension(sourcePath, "./src/main.tsx");
  const dist = join(cacheRoot, "installed-lab/pstdio.lab.view.labPage/dist");
  mkdirSync(dist, { recursive: true });
  for (const file of ["module.js", ...Array.from({ length: 8 }, (_, index) => `chunk-${index}.js`)])
    writeFileSync(join(dist, file), `export const file = ${JSON.stringify(file)};`);
  const rows = [
    {
      id: "installed-lab",
      install_name: "extension-lab",
      source_path: sourcePath,
      last_error_json: null as Record<string, unknown> | null,
    },
  ];
  let catalog!: ProjectExtensionRuntimeCatalog;
  const app = createApp({
    cacheRoot,
    sourcePath,
    sources: rows,
    onCatalog: (value) => {
      catalog = value;
    },
  });
  return { root, sourcePath, app, rows, catalog: () => catalog };
};

test("serves a chunk graph without repeatedly normalizing its unchanged source", async () => {
  const f = fixture();
  const normalization = spyOn(extensions, "normalizeExtensionSources");
  try {
    expect((await f.app.request(`${webviewBasePath}/assets/module.js`)).status).toBe(200);
    const initial = normalization.mock.calls.length;
    expect(initial).toBeGreaterThan(0);
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) => f.app.request(`${webviewBasePath}/assets/chunk-${index}.js`)),
    );
    expect(responses.map((response) => response.status)).toEqual(Array(8).fill(200));
    expect(await responses[7]!.text()).toContain('"chunk-7.js"');
    expect(normalization.mock.calls.length).toBe(initial);
  } finally {
    normalization.mockRestore();
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("asset lookup remains isolated from mutable contribution inspection results", async () => {
  const f = fixture();
  try {
    expect((await f.app.request(`${webviewBasePath}/assets/module.js`)).status).toBe(200);
    const exposed = await f.catalog().getSourcesRuntime([{ source_path: f.sourcePath, source_kind: "local_path" }]);
    exposed.views.splice(0);
    exposed.diagnostics.push({ code: "consumer-only", severity: "error", message: "Local inspection" });
    const next = await f.catalog().getSourcesRuntime([{ source_path: f.sourcePath, source_kind: "local_path" }]);
    expect(next.views).toHaveLength(1);
    expect(next.diagnostics.some((entry) => entry.code === "consumer-only")).toBe(false);
    const selected = await f
      .catalog()
      .getSourceWebview({ source_path: f.sourcePath, source_kind: "local_path" }, webviewScope.webviewId);
    expect(selected).not.toBeNull();
    selected!.entry.path = "./unsupported.html";
    expect((await f.app.request(`${webviewBasePath}/assets/chunk-0.js`)).status).toBe(200);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("cached asset declarations observe adopted removals and source identity conflicts", async () => {
  const f = fixture();
  try {
    expect((await f.app.request(`${webviewBasePath}/assets/module.js`)).status).toBe(200);
    f.rows[0]!.last_error_json = { code: "extension_identity_conflict" };
    expect((await f.app.request(`${webviewBasePath}/assets/chunk-0.js`)).status).toBe(404);
    f.rows[0]!.last_error_json = null;
    expect((await f.app.request(`${webviewBasePath}/assets/chunk-0.js`)).status).toBe(200);
    writeFileSync(join(f.sourcePath, "extension.ts"), "export default { views: [] };\n");
    await acceptPreparedRevision(
      f.sourcePath,
      await prepareExtensionRevision(f.sourcePath, { extensionApiMode: legacyExtensionApi }),
    );
    f.catalog().invalidate({ sourcePath: f.sourcePath, reason: "source_changed" });
    expect((await f.app.request(`${webviewBasePath}/assets/module.js`)).status).toBe(404);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("asset lookup retains declared aliases for historically renamed owners", async () => {
  const f = fixture();
  try {
    const path = join(f.sourcePath, "package.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    manifest.name = "planner";
    writeFileSync(path, JSON.stringify(manifest));
    const scope = { ...webviewScope, webviewId: "pstdio.planner.view.labPage" };
    const dist = join(f.root, "cache", scope.installedExtensionId, scope.webviewId, "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, "module.js"), "export const alias = true;");
    const legacy = historicalContributionId({ extensionId: "pstdio.planner", kind: "view", id: "labPage" });
    expect(legacy).toBeTruthy();
    expect(legacy).not.toBe(scope.webviewId);
    const alias = webviewAccess.assetUrl({ ...scope, webviewId: legacy! }, "module.js");
    const response = await f.app.request(alias);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("alias = true");
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

for (const scenario of ["single", "sibling", "late removal"] as const)
  test(`serves the accepted webview artifact when the live entry is removed (${scenario})`, async () => {
    const f = fixture();
    const id = webviewScope.webviewId;
    const sibling = "pstdio.lab.view.other";
    const row = f.rows[0]!;
    const entry = join(f.sourcePath, "src/main.tsx");
    let invalidateDependency: (() => void) | undefined;
    const errors: unknown[] = [];
    let removeDuringReport = scenario === "late removal";
    const manager = createExtensionWebviewBuildManager({
      listInstalledSources: async () => [{ ...row, updated_at: "now" }],
      webviewCacheRoot: join(f.root, "cache"),
      onError: (error) => errors.push(error),
      reportBuildFailure: async (_, webviewId, cause) => {
        invalidateDependency?.();
        row.last_error_json = updateWebviewFailure(row.last_error_json, webviewId, {
          code: "extension_webview_build_failed",
          webviewId,
          message: String(cause),
        });
        return "reported";
      },
      reportBuildSuccess: async (_, viewId) => {
        if (removeDuringReport) {
          removeDuringReport = false;
          await Bun.sleep(0);
          rmSync(entry);
        }
        row.last_error_json = updateWebviewFailure(row.last_error_json, viewId);
        return "reported";
      },
    });
    const read = async () => (await f.app.request(`${webviewBasePath}/assets/module.js`)).text();
    try {
      if (scenario !== "single") writeViews(f.sourcePath, { labPage: "src/main.tsx", other: "src/other.tsx" });
      const revision = await prepareExtensionRevision(f.sourcePath, { extensionApiMode: legacyExtensionApi });
      const distDir = join(f.root, "prepared");
      mkdirSync(distDir);
      await Bun.write(join(distDir, "module.js"), "export default 'accepted';");
      revision.webviews = { [id]: { id: "fixture", distDir } };
      if (scenario !== "single") revision.webviews[sibling] = { id: "sibling", distDir };
      await acceptPreparedRevision(f.sourcePath, revision);
      if (!removeDuringReport) rmSync(entry);
      writeFileSync(join(f.sourcePath, "extension.ts"), "export default {};");
      await manager.refresh(f.sourcePath);
      expect(errors).toEqual([]);
      expect(webviewFailures(row.last_error_json).map((item) => item.webviewId)).toEqual([id]);
      expect(await read()).toContain("'accepted'");
      expect(row.last_error_json?.message).toContain("main.tsx");
      if (scenario === "sibling") {
        const other = join(f.sourcePath, "src/other.tsx");
        writeFileSync(other, "export const broken = ;");
        await manager.refresh(f.sourcePath);
        expect(
          webviewFailures(row.last_error_json)
            .map((item) => item.webviewId)
            .sort(),
        ).toEqual([id, sibling].sort());
        const dependency = join(f.sourcePath, "node_modules", "widget", "index.js");
        await Bun.write(dependency, "export const value = true;");
        writeFileSync(other, 'import { value } from "widget"; console.log(value);');
        // While the first view's failure is recorded, invalidate the queued sibling repair.
        invalidateDependency = () => writeFileSync(dependency, "export const value = ;");
        await manager.refresh(f.sourcePath);
        expect(
          webviewFailures(row.last_error_json)
            .map((item) => item.webviewId)
            .sort(),
        ).toEqual([id, sibling].sort());
        invalidateDependency = undefined;
        writeFileSync(dependency, "export const value = true;");
        await manager.refresh(f.sourcePath);
        expect(webviewFailures(row.last_error_json).map((item) => item.webviewId)).toEqual([id]);
        expect((await extensions.readAcceptedRevision(f.sourcePath, legacyExtensionApi))?.webviews).toEqual(
          revision.webviews,
        );
        expect(errors).toEqual([]);
      }
      if (scenario !== "single") return;
      writeFileSync(entry, "export const broken = ;");
      await manager.refresh(f.sourcePath);
      expect(await read()).toContain("throw new Error");
      expect(row.last_error_json?.message).not.toContain("Missing extension webview source files");
      rmSync(join(f.sourcePath, "package.json"));
      await manager.refresh(f.sourcePath);
      expect(row.last_error_json?.message).toContain("package.json");
      expect(await read()).toContain("'accepted'");
      rmSync(distDir, { recursive: true });
      expect(await read()).toContain("package.json");
      expect(errors).toEqual([]);
    } finally {
      manager.dispose();
      rmSync(f.root, { recursive: true, force: true });
    }
  });

test.each([
  "idle",
  "removed",
  "disposed",
  "failed",
] as const)("startup serves accepted status views immediately and handles deferred checks on %s", async (scenario) => {
  const f = fixture();
  const id = webviewScope.webviewId;
  const row = { ...f.rows[0]!, updated_at: "now" };
  if (scenario === "failed") row.last_error_json = { message: "Failed to rebuild" };
  let idle = () => {};
  const usage = createWebviewUsage(join(f.root, "cache"), legacyExtensionApi, (run) => {
    idle = run;
    return () => {
      idle = () => {};
    };
  });
  const checks: string[] = [];
  try {
    const revision = await prepareExtensionRevision(f.sourcePath, { extensionApiMode: legacyExtensionApi });
    const distDir = join(f.root, "prepared");
    mkdirSync(distDir);
    await Bun.write(join(distDir, "module.js"), "export default 'accepted';");
    revision.webviews = { [id]: { id: "fixture", distDir } };
    await acceptPreparedRevision(f.sourcePath, revision);
    expect(await usage.serveAccepted(row, id, () => checks.push("first"))).toBe(true);
    expect(await usage.serveAccepted(row, id, () => checks.push("chunk"))).toBe(true);
    expect(checks).toEqual(scenario === "failed" ? ["first"] : []);
    if (scenario === "removed") await usage.reconcile([], async () => {});
    if (scenario === "disposed") usage.dispose();
    idle();
    idle();
    expect(checks).toEqual(scenario === "idle" || scenario === "failed" ? ["first"] : []);
  } finally {
    usage.dispose();
    rmSync(f.root, { recursive: true, force: true });
  }
});
