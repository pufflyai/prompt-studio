import { expect, spyOn, test } from "bun:test";
import { realpathSync } from "node:fs";
import * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../test-utils/create-test-app";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { writeExtension } from "./default-extensions-test-fixtures";
import { installedSourceIssue } from "./live-source-health";
import { listProjectExtensionInventory } from "./project-extension-inventory";

test("reports a broken live source behind an accepted revision before navigation", async () => {
  const root = await mkdtemp(join(tmpdir(), "installed-health-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = root;
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const project = folderProjectInput({ name: "Health" });
  const repo = realpathSync(project.initial_workspace.params.path);
  const lab = join(repo, ".pstdio/extensions/lab");
  const home = join(repo, ".pstdio/extensions/demo-home");
  writeExtension(lab, "lab");
  writeExtension(home, "demo-home");
  const dep = join(lab, "node_modules/demo-dep");
  const install = async (target = dep) => {
    await mkdir(target, { recursive: true });
    await writeFile(
      join(target, "package.json"),
      JSON.stringify({ name: "demo-dep", main: "index.js", version: "1.0.0" }),
    );
    await writeFile(join(target, "index.js"), "export default {}");
  };
  await install();
  const manifest = join(lab, "package.json");
  await writeFile(
    manifest,
    JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), dependencies: { "demo-dep": "1.0.0" } }),
  );
  await writeFile(join(lab, "extension.ts"), 'import definition from "demo-dep"; export default definition;');
  let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
  try {
    handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
    const response = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(project),
    });
    const { id } = (await response.json()) as { id: string };
    const { deps, app } = handle;
    const snapshot = async () => (await deps.extensionRuntimeCatalog.get(id)).runtime;
    const health = async () => (await listProjectExtensionInventory(deps, id)).extensions;
    const ui = async () =>
      (await (await app.request(`/v1/projects/${id}/extensions/ui`)).json()) as {
        diagnostics: { code: string; extensionId: string; message: string }[];
      };
    const waitForIssues = async (count: number) => {
      for (let i = 0; i < 100; i++) {
        if ((await snapshot()).diagnostics.length === count) return;
        await Bun.sleep(50);
      }
      expect((await snapshot()).diagnostics).toHaveLength(count);
    };
    const check = async () =>
      (await (await app.request(`/v1/projects/${id}/extensions/diagnostics?scope=repo`)).json()) as {
        installed: { extensionId: string; message: string }[];
        roots: { check: { diagnostics: { code: string; message: string }[] } }[];
      };
    expect((await snapshot()).extensions).toHaveLength(2);
    expect((await ui()).diagnostics).toHaveLength(0);
    const catalog = deps.extensionRuntimeCatalog;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const invalidated = Promise.withResolvers<void>();
    const installIndexes = deps.extensionStorageService.installIndexes;
    deps.extensionStorageService.installIndexes = async (...args) => {
      await installIndexes(...args);
      entered.resolve();
      await release.promise;
    };
    catalog.invalidate({ projectId: id, reason: "runtime_refresh" });
    const pending = snapshot();
    const unsubscribe = catalog.subscribeInvalidation((event) => {
      if (event.sourcePath === lab && event.reason === "source_changed") invalidated.resolve();
    });
    try {
      await entered.promise;
      await rm(dep, { recursive: true });
      expect(await Promise.race([invalidated.promise.then(() => true), Bun.sleep(5000).then(() => false)])).toBe(true);
    } finally {
      unsubscribe();
      deps.extensionStorageService.installIndexes = installIndexes;
      release.resolve();
      await pending;
    }
    await waitForIssues(1);
    await rm(join(home, "package.json"));
    await waitForIssues(2);
    expect((await snapshot()).extensions).toHaveLength(2);
    expect((await health()).map((row) => row.status)).toEqual(["loaded", "loaded"]);
    const issues = (await ui()).diagnostics;
    expect(issues).toHaveLength(2);
    expect(issues.find((d) => d.extensionId === "pstdio.lab")?.message).toContain("demo-dep");
    expect(issues.find((d) => d.extensionId === "pstdio.demo-home")?.message).toContain("package.json");
    const reads = spyOn(fs, "readFile");
    try {
      await health();
      expect((await installedSourceIssue(lab))?.message).toContain("demo-dep");
      await ui();
      expect(reads.mock.calls.filter(([file]) => file === manifest)).toHaveLength(0);
    } finally {
      reads.mockRestore();
    }
    const report = await check();
    const directory = report.roots[0]!.check.diagnostics;
    expect(directory.some((d) => d.message.includes("demo-dep"))).toBe(true);
    expect(directory.some((d) => d.code === "extension_manifest_not_found")).toBe(true);
    expect(report.installed).toHaveLength(2);
    expect(report.installed.find((d) => d.extensionId === "pstdio.lab")?.message).toContain("demo-dep");
    const hoisted = join(repo, "node_modules/demo-dep");
    await install(hoisted);
    await waitForIssues(1);
    await rm(hoisted, { recursive: true });
    await waitForIssues(2);
    await install();
    await waitForIssues(1);
    expect((await check()).installed.map((d) => d.extensionId)).toEqual(["pstdio.demo-home"]);
    writeExtension(home, "demo-home");
    await waitForIssues(0);
    expect((await snapshot()).diagnostics).toHaveLength(0);
    expect((await health()).map((row) => row.lastError)).toEqual([null, null]);
    expect((await check()).installed).toEqual([]);
  } finally {
    await handle?.close();
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
    await rm(root, { recursive: true, force: true });
  }
});
