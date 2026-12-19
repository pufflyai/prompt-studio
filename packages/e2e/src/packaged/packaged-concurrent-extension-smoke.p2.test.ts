import { afterEach, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { enablePackagedProjectExtension } from "./packaged-project-extensions";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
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
  const extensionPath = join(root, "extensions", "shared-entry");
  mkdirSync(extensionPath, { recursive: true });
  writeFileSync(
    join(extensionPath, "package.json"),
    JSON.stringify({
      name: "shared-entry",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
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
  "a compiled host upgrades both installs with the available workers after its executable changes",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "packaged-install-pool-"));
    const repo = join(root, "project");
    const entered = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const release = Promise.withResolvers<void>();
    const gate = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      // The gate holds both requests open until the test releases them.
      idleTimeout: PACKAGED_TEST_TIMEOUT / 1_000,
      fetch: async (request) => {
        entered[Number(new URL(request.url).pathname.slice(1))]!.resolve();
        await release.promise;
        return new Response("ready");
      },
    });
    let child: ChildProcess | undefined;
    const installs: Promise<Response>[] = [];
    cleanFixture = async () => {
      const responses = Promise.allSettled(installs);
      release.resolve();
      await gate.stop(true);
      if (child) await stopProcess(child);
      await responses;
      await removeTestDirectory(root);
    };

    const writeSource = (index: number, version: string, entry: string) => {
      const source = join(repo, `source-${index}`);
      mkdirSync(source, { recursive: true });
      writeFileSync(
        join(source, "package.json"),
        JSON.stringify({
          name: `concurrent-${index}`,
          publisher: "test",
          version,
          main: "./extension.ts",
          engines: { pstdio: `^${EXTENSION_API_VERSION}` },
        }),
      );
      writeFileSync(join(source, "extension.ts"), entry);
    };
    for (let index = 0; index < 2; index++) writeSource(index, "1.0.0", "export default {};");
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
    const inventoryUrl = `${path}?installedOnly=true`;
    const initial = await fetch(inventoryUrl, { headers });
    expect(initial.status).toBe(200);
    const { upgradeConcurrency } = (await initial.json()) as { upgradeConcurrency: number };
    expect(upgradeConcurrency).toBeGreaterThanOrEqual(1);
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
    for (let index = 0; index < 2; index++) {
      writeSource(
        index,
        "1.0.1",
        `await fetch(${JSON.stringify(new URL(String(index), gate.url).href)}); export default {};`,
      );
      installs.push(install(index, true));
    }
    // A one-worker host cannot admit the other evaluation until the first is released.
    // Surface an early install failure immediately instead of waiting for a gate it never reaches.
    const evaluations = entered.map((entry, index) =>
      Promise.race([
        entry.promise,
        installs[index]!.then((response) => {
          throw new Error(`Install ${index} returned HTTP ${response.status} before evaluation`);
        }),
      ]),
    );
    if (upgradeConcurrency === 1) await Promise.race(evaluations);
    else await Promise.all(evaluations);
    const ready = await fetch(`${host.baseUrl}/runtime/ready`, { headers });
    expect(ready.status).toBe(200);
    release.resolve();
    await Promise.all(evaluations);
    for (const response of await Promise.all(installs)) {
      expect(response.status).toBe(201);
      await response.json();
    }
    const inventory = await fetch(inventoryUrl, { headers });
    expect(inventory.status).toBe(200);
    const result = (await inventory.json()) as { extensions: { installName: string; enabled: boolean }[] };
    for (let index = 0; index < 2; index++)
      expect(result.extensions).toContainEqual(
        expect.objectContaining({ installName: `concurrent-${index}`, version: "1.0.1", enabled: true }),
      );
  },
  PACKAGED_TEST_TIMEOUT,
);
