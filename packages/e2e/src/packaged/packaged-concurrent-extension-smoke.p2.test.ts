import { afterEach, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { enablePackagedProjectExtension } from "./packaged-project-extensions";
import {
  initializePackagedHome,
  runtimeAuthorization,
  startPackagedServe,
  stopProcess,
} from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";
import { removeTestDirectory } from "./remove-test-directory";

setupPackagedSmokeTests();

let cleanFixture: (() => Promise<void>) | undefined;

// Bun can interrupt the test body before its finally block runs.
afterEach(async () => {
  const cleanup = cleanFixture;
  cleanFixture = undefined;
  await cleanup?.();
});

const exerciseSharedExtension = async () => {
  const started = performance.now();
  const phase = (name: string) =>
    console.info(`Shared extension +${Math.round(performance.now() - started)}ms ${name}`);
  const root = mkdtempSync(join(tmpdir(), "packaged-concurrent-extension-"));
  let child: ChildProcess | undefined;
  cleanFixture = async () => {
    try {
      if (child) await stopProcess(child);
    } finally {
      await removeTestDirectory(root);
    }
  };

  // Startup discovery and all four projects must see the same complete source tree.
  const extensionPath = join(await initializePackagedHome(root), "extensions", "shared-entry");
  mkdirSync(extensionPath, { recursive: true });
  writeFileSync(
    join(extensionPath, "package.json"),
    JSON.stringify({
      name: "shared-entry",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(
    join(extensionPath, "extension.ts"),
    'import { marker } from "./shared"; export default { commands: [{ id: "check", ref: { kind: "command", id: "check" }, title: "Shared entry", run: async () => marker }] };',
  );
  writeFileSync(join(extensionPath, "shared.ts"), 'export const marker = "loaded";');

  const host = await startPackagedServe(root);
  child = host.child;
  phase("creating projects");
  const projects = await Promise.all(
    Array.from({ length: 4 }, async (_, index) => {
      const response = await fetch(`${host.baseUrl}/v1/projects`, {
        method: "POST",
        headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: `Concurrent project ${index}` })),
      });
      expect(response.status).toBe(201);
      const project = (await response.json()) as { id: string; extension_warnings?: unknown[] };
      return project;
    }),
  );
  // Keep creation and activation concurrent within each phase, without
  // changing a shared installation while another project is still syncing it.
  phase("enabling extensions");
  await Promise.all(projects.map((project) => enablePackagedProjectExtension(host, project.id, "shared-entry")));
  phase("checking commands");
  const instances: Array<{ projectId: string; instanceId: string }> = [];
  for (const project of projects) {
    expect(project.extension_warnings ?? []).toEqual([]);
    const response = await fetch(`${host.baseUrl}/v1/projects/${project.id}/extensions?installedOnly=true`, {
      headers: runtimeAuthorization(host.descriptor),
    });
    expect(response.status).toBe(200);
    const catalog = (await response.json()) as {
      extensions: Array<{ id: string; installName: string; enabled: boolean }>;
    };
    expect(catalog.extensions).toContainEqual(expect.objectContaining({ installName: "shared-entry", enabled: true }));
    instances.push({
      projectId: project.id,
      instanceId: catalog.extensions.find(({ installName }) => installName === "shared-entry")!.id,
    });
    const command = await fetch(
      `${host.baseUrl}/v1/projects/${project.id}/extensions/commands/test.shared-entry.command.check/execute`,
      {
        method: "POST",
        headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
        body: JSON.stringify({ params: {} }),
      },
    );
    expect(command.status).toBe(200);
    expect(await command.json()).toMatchObject({ outcome: { status: "success", value: "loaded" } });
  }

  phase("reloading transitive imports");
  writeFileSync(join(extensionPath, "added.ts"), 'export const marker = "updated";');
  writeFileSync(join(extensionPath, "shared.ts"), 'export { marker } from "./added";');
  for (const { projectId, instanceId } of instances) {
    const reloaded = await fetch(`${host.baseUrl}/v1/projects/${projectId}/extensions/${instanceId}/reload`, {
      method: "POST",
      headers: runtimeAuthorization(host.descriptor),
    });
    expect(reloaded.status).toBe(200);
    expect(await reloaded.json()).toMatchObject({ status: "loaded", lastError: null });
    const command = await fetch(
      `${host.baseUrl}/v1/projects/${projectId}/extensions/commands/test.shared-entry.command.check/execute`,
      {
        method: "POST",
        headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
        body: JSON.stringify({ params: {} }),
      },
    );
    expect(command.status).toBe(200);
    expect(await command.json()).toMatchObject({ outcome: { status: "success", value: "updated" } });
  }
  phase("verified all four reloads");
};

// The cold host can still be creating projects at 30 s on a shared Linux runner.
// Keep the four concurrent requests and the larger platform allowances.
test(
  "loads a shared extension across projects and reloads edited transitive imports",
  exerciseSharedExtension,
  Math.max(60_000, PACKAGED_TEST_TIMEOUT),
);

test(
  "a compiled host upgrades two extensions after its executable changes",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "packaged-install-pool-"));
    const repo = join(root, "project");
    let child: ChildProcess | undefined;
    cleanFixture = async () => {
      try {
        if (child) await stopProcess(child);
      } finally {
        await removeTestDirectory(root);
      }
    };

    const writeSource = (index: number, version: string) => {
      const source = join(repo, `source-${index}`);
      mkdirSync(source, { recursive: true });
      writeFileSync(
        join(source, "package.json"),
        JSON.stringify({
          name: `concurrent-${index}`,
          publisher: "test",
          version,
          main: "./extension.ts",
          engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
        }),
      );
      writeFileSync(join(source, "extension.ts"), `// ${version}\nexport default {};`);
    };
    for (let index = 0; index < 2; index++) writeSource(index, "1.0.0");
    const executable = join(root, process.platform === "win32" ? "pstdio.exe" : "pstdio");
    copyFileSync(PACKAGED_BINARY_PATH, executable);
    const host = await startPackagedServe(root, {}, executable);
    child = host.child;
    const headers = { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" };
    const created = await fetch(`${host.baseUrl}/v1/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify(folderProjectInput({ name: "Concurrent installs" }, repo)),
    });
    expect(created.status).toBe(201);
    const project = (await created.json()) as { id: string };
    const path = `${host.baseUrl}/v1/projects/${project.id}/extensions`;
    const install = (index: number, force: boolean) =>
      fetch(`${path}/install`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          source: { kind: "project-folder", path: `source-${index}` },
          installName: `concurrent-${index}`,
          skipInstall: true,
          force,
        }),
      });
    // Seed both revisions sequentially before the update starts another worker.
    for (let index = 0; index < 2; index++) {
      const first = await install(index, false);
      expect(first.status).toBe(201);
      expect((await first.json()).extension.version).toBe("1.0.0");
    }
    const stamp = statSync(executable);
    utimesSync(executable, stamp.atime, new Date(stamp.mtimeMs + 2000));
    for (let index = 0; index < 2; index++) writeSource(index, "1.0.1");
    // Exercise the running host and any new worker without blocking an
    // evaluation on a peer that may still need exclusive preparation.
    const upgrades = await Promise.all([install(0, true), install(1, true)]);
    for (const response of upgrades) {
      expect(response.status).toBe(201);
      expect((await response.json()).extension.version).toBe("1.0.1");
    }
    const inventory = await fetch(`${path}?installedOnly=true`, { headers });
    expect(inventory.status).toBe(200);
    const result = (await inventory.json()) as { extensions: { installName: string; enabled: boolean }[] };
    for (let index = 0; index < 2; index++)
      expect(result.extensions).toContainEqual(
        expect.objectContaining({ installName: `concurrent-${index}`, version: "1.0.1", enabled: true }),
      );
  },
  PACKAGED_TEST_TIMEOUT,
);
