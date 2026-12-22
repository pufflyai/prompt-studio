import { expect, spyOn, test } from "bun:test";
import { realpathSync } from "node:fs";
import * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { writeExtension } from "./default-extensions-test-fixtures";
import * as preparation from "./extension-preparation";
import { installedSourceIssue, liveSourceHealth } from "./live-source-health";
import { listProjectExtensionInventory } from "./project-extension-inventory";

// Pause the active provider during catalog installation so a real filesystem
// change can invalidate the pending snapshot before it is published.
const holdInstallation = (deps: EndpointApp["deps"], paused: () => Promise<void>) => {
  const records = deps.recordsService;
  if (records) {
    const begin = records.beginReadModelInstallation;
    records.beginReadModelInstallation = async (...args) => {
      const installation = await begin(...args);
      await paused();
      return installation;
    };
    return () => {
      records.beginReadModelInstallation = begin;
    };
  }
  const storage = deps.extensionStorageService!;
  const install = storage.installIndexes;
  storage.installIndexes = async (...args) => {
    await install(...args);
    await paused();
  };
  return () => {
    storage.installIndexes = install;
  };
};

testProjectHome(
  "reports a broken live source behind an accepted revision before navigation",
  async ({ open, mode }) => {
    const project = folderProjectInput({ name: "Health" });
    const workspace = realpathSync(project.initial_workspace.params.path);
    const repo = join(workspace, "packages", "example");
    await mkdir(repo, { recursive: true });
    project.initial_workspace.params.path = repo;
    const lab = join(repo, ".pstdio/extensions/lab");
    const home = join(repo, ".pstdio/extensions/demo-home");
    writeExtension(lab, "lab", undefined, `^${mode.apiVersion}`);
    writeExtension(home, "demo-home", undefined, `^${mode.apiVersion}`);
    const dep = join(lab, "node_modules/@demo/demo-dep");
    const install = async (target = dep) => {
      await mkdir(target, { recursive: true });
      await writeFile(
        join(target, "package.json"),
        JSON.stringify({ name: "@demo/demo-dep", main: "index.js", version: "1.0.0" }),
      );
      const definition =
        mode.storage === "records" ? { storage: { kinds: { item: { indexes: [{ orderBy: ["title"] }] } } } } : {};
      await writeFile(join(target, "index.js"), `export default ${JSON.stringify(definition)};`);
    };
    await install();
    const manifest = join(lab, "package.json");
    await writeFile(
      manifest,
      JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), dependencies: { "@demo/demo-dep": "1.0.0" } }),
    );
    await writeFile(join(lab, "extension.ts"), 'import definition from "@demo/demo-dep"; export default definition;');
    const handle = await open();
    try {
      await handle.startupSettled;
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
      let loads = 0;
      const restore = holdInstallation(deps, async () => {
        loads++;
        entered.resolve();
        await release.promise;
      });
      catalog.invalidate({ projectId: id, reason: "runtime_refresh" });
      const pending = snapshot();
      let changes = 0;
      const unsubscribe = catalog.subscribeInvalidation((event) => {
        if (event.sourcePath === lab && event.reason === "source_changed") {
          changes++;
          invalidated.resolve();
        }
      });
      try {
        expect(await Promise.race([entered.promise.then(() => true), Bun.sleep(5000).then(() => false)])).toBe(true);
        await mkdir(join(repo, "node_modules", "unrelated"), { recursive: true });
        await Bun.sleep(400);
        expect(loads).toBe(1);
        expect(changes).toBe(0);
        await rm(dep, { recursive: true });
        expect(await Promise.race([invalidated.promise.then(() => true), Bun.sleep(5000).then(() => false)])).toBe(
          true,
        );
      } finally {
        unsubscribe();
        restore();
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
      expect(issues.find((d) => d.extensionId === "pstdio.lab")?.message).toContain("@demo/demo-dep");
      expect(issues.find((d) => d.extensionId === "pstdio.demo-home")?.message).toContain("package.json");
      const reads = spyOn(fs, "readFile");
      try {
        await health();
        expect((await installedSourceIssue(lab, mode))?.message).toContain("@demo/demo-dep");
        await ui();
        expect(reads.mock.calls.filter(([file]) => file === manifest)).toHaveLength(0);
      } finally {
        reads.mockRestore();
      }
      const report = await check();
      const directory = report.roots[0]!.check.diagnostics;
      expect(directory.some((d) => d.message.includes("@demo/demo-dep"))).toBe(true);
      expect(directory.some((d) => d.code === "extension_manifest_not_found")).toBe(true);
      expect(report.installed).toHaveLength(2);
      expect(report.installed.find((d) => d.extensionId === "pstdio.lab")?.message).toContain("@demo/demo-dep");
      const hoisted = join(workspace, "node_modules/@demo/demo-dep");
      const broken = await snapshot();
      await mkdir(hoisted, { recursive: true });
      await Bun.sleep(400);
      expect(await snapshot()).toBe(broken);
      await install(hoisted);
      await waitForIssues(1);
      // A catalog read can see a missing package during a brief replacement.
      // Restoring it before the next observation must clear that diagnostic.
      await rm(hoisted, { recursive: true });
      catalog.invalidate({ projectId: id, reason: "runtime_refresh" });
      expect((await snapshot()).diagnostics).toHaveLength(2);
      await install(hoisted);
      await waitForIssues(1);
      const modules = join(workspace, "node_modules");
      await fs.rename(modules, join(workspace, "old-modules"));
      await waitForIssues(2);
      await install(hoisted);
      await waitForIssues(1);
      // Replace a complete tree inside the debounce window. The next manifest
      // removal must still be observed on the replacement directory.
      await fs.rename(modules, join(workspace, "previous-modules"));
      await fs.rename(join(workspace, "old-modules"), modules);
      await Bun.sleep(400);
      await rm(join(hoisted, "package.json"));
      await waitForIssues(2);
      await install();
      await waitForIssues(1);
      expect((await check()).installed.map((d) => d.extensionId)).toEqual(["pstdio.demo-home"]);
      writeExtension(home, "demo-home", undefined, `^${mode.apiVersion}`);
      await waitForIssues(0);
      expect((await snapshot()).diagnostics).toHaveLength(0);
      expect((await health()).map((row) => row.lastError)).toEqual([null, null]);
      expect((await check()).installed).toEqual([]);
    } finally {
      await handle.close();
    }
  },
  30_000,
);

test("unchanged manifest health does not queue behind extension evaluations", async () => {
  const root = await mkdtemp(join(tmpdir(), "manifest-health-"));
  const file = join(root, "package.json");
  const runs = spyOn(preparation, "runExtensionPreparation");
  try {
    await writeFile(file, "{}");
    expect(await liveSourceHealth(root)).toBeUndefined();
    runs.mockClear();
    expect(await liveSourceHealth(root)).toBeUndefined();
    expect(runs.mock.calls.filter(([task]) => task === "source.fingerprint")).toHaveLength(0);
    await writeFile(join(root, "replacement"), JSON.stringify({ dependencies: { "missing-health-fixture": "*" } }));
    await fs.rename(join(root, "replacement"), file);
    expect((await liveSourceHealth(root))?.message).toContain("missing-health-fixture");
    expect(runs.mock.calls.filter(([task]) => task === "source.fingerprint")).toHaveLength(1);
  } finally {
    runs.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
