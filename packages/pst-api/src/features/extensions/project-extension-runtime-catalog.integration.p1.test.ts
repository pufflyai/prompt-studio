import { describe, expect, spyOn } from "bun:test";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { loadExtensionPackage, readAcceptedRevision } from "pst-extensions";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import type { AppBindings } from "../../types";
import { legacyStorage } from "../legacy-storage";
import { fireExtensionEvent } from "./extension-event-runtime";
import { ExtensionRuntimeGenerationStaleError } from "./project-extension-runtime-snapshot";
import { runWithRuntimeSnapshot } from "./project-runtime-execution";

let app: OpenAPIHono<AppBindings>;
let handle: EndpointApp;
let tempRoot: string;
let sourcePath: string;
let projectId: string;
const usesRecords = () => handle.deps.extensionApiMode.storage === "records";
const indexDeclaration = (field: string) =>
  usesRecords()
    ? `storage: { kinds: { item: { indexes: [{orderBy:[${JSON.stringify(field)}]}] } } }`
    : `storageIndexes: [{ name: ${JSON.stringify(field)}, fields: { title: { path: ["title"], type: "string" } } }]`;
const titleQuery = (field: string) =>
  usesRecords()
    ? `{ kind:"item", orderBy:${JSON.stringify(field)},limit:10 }`
    : `{ index:${JSON.stringify(field)},fields:["title"] }`;

const writeExtension = (root: string, commandTitle: string, name = "lab") => {
  const extensionRoot = join(root, "extensions", name);
  mkdirSync(extensionRoot, { recursive: true });
  writeFileSync(
    join(extensionRoot, "package.json"),
    JSON.stringify({
      name,
      version: "1.0.0",
      displayName: "Extension Lab",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
    }),
  );
  writeFileSync(
    join(extensionRoot, "extension.ts"),
    `export default {
      ${usesRecords() ? "storage:{kinds:{item:{}}}," : ""}
      commands: [
        {
          id: "ping",
          ref: { kind: "command", id: "ping" },
          title: ${JSON.stringify(commandTitle)},
          async run() {
            return { ok: true };
          },
        },
      ],
    };`,
  );
  return extensionRoot;
};

const createJson = async (path: string, body: unknown) => {
  const response = await app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json();
};

const installCaller = async () => {
  const callerPath = writeExtension(tempRoot, "Ask Lab", "caller");
  writeFileSync(
    join(callerPath, "extension.ts"),
    `export default { commands: [
      { id: "ping", ref: { kind: "command", id: "ping" }, title: "Ask Lab",
        async run(ctx) {
          const outcome = await ctx.commands.execute({ kind: "command", extensionId: "pstdio.lab", id: "ping" }, { params: {} });
          if (!outcome.ok) throw new Error(outcome.reason);
          return outcome.value;
        } },
      { id: "structured", ref: { kind: "command", id: "structured" }, title: "Load from Lab",
        async run(ctx) {
          const outcome = await ctx.commands.execute({ kind: "command", extensionId: "pstdio.lab", id: "ping" }, { params: {} });
          if (outcome.ok) return outcome.value;
          const reason = "Could not load from Lab";
          throw new Error(reason, { cause: ctx.commands.reject({ reason, cause: { dependencies: [outcome] } }) });
        } },
      { id: "guarded", ref: { kind: "command", id: "guarded" }, title: "Guarded by Lab", run: () => "ready" },
      { id: "unrelated", ref: { kind: "command", id: "unrelated" }, title: "Fail after handling Lab",
        async run(ctx) {
          await ctx.commands.execute({ kind: "command", extensionId: "pstdio.lab", id: "ping" }, { params: {} });
          throw new Error("An unrelated command failure");
        } },
      { id: "untrusted", ref: { kind: "command", id: "untrusted" }, title: "Reject with custom details",
        run(ctx) {
          throw new Error("The extension rejected the command", { cause: ctx.commands.reject({
            reason: "The extension rejected the command", diagnostics: [
              { code: "extension_reload_required", extensionId: "pstdio.lab", severity: "error", message: "Custom detail" },
              { code: "custom_detail", severity: "warning", message: "A normal extension diagnostic" }
            ]
          }) });
        } }
    ] };`,
  );
  const caller = await createJson(`/v1/projects/${projectId}/extensions/installed/caller/enable`, {
    displayName: "Caller",
    extensionId: "pstdio.caller",
    manifest: { id: "pstdio.caller", name: "caller" },
    name: "caller",
    sourceHash: null,
    sourceKind: "local_path",
    sourcePath: callerPath,
    sourceRef: null,
    version: null,
  });
  expect(caller.instanceId).toBeString();
};

const expectLabReloadRequired = async (
  path: string,
  instanceId: string,
  reason: unknown = expect.stringContaining("different definition"),
) => {
  expect((await createJson(path, { params: {} })).outcome).toMatchObject({
    ok: false,
    reason,
    diagnostics: [
      expect.objectContaining({
        code: "extension_reload_required",
        extensionId: "pstdio.lab",
        metadata: { instanceId },
      }),
    ],
  });
};

const expectStructuredLabFailure = (instanceId: string) =>
  expectLabReloadRequired(
    `/v1/projects/${projectId}/extensions/commands/pstdio.caller.command.structured/execute`,
    instanceId,
    "Could not load from Lab",
  );

const expectOnlyHostReloadDiagnostics = async () => {
  for (const command of ["unrelated", "untrusted"]) {
    const path = `/v1/projects/${projectId}/extensions/commands/pstdio.caller.command.${command}/execute`;
    const { outcome } = await createJson(path, { params: {} });
    expect(outcome).toMatchObject({ ok: false });
    expect(outcome.diagnostics ?? []).not.toContainEqual(
      expect.objectContaining({ code: "extension_reload_required" }),
    );
    if (command === "untrusted")
      expect(outcome.diagnostics).toContainEqual(expect.objectContaining({ code: "custom_detail" }));
  }
};

const testCatalog = (name: string, run: () => Promise<void>, timeout?: number) =>
  testProjectHome(
    name,
    async ({ root, open }) => {
      tempRoot = root;
      const previousLogTargets = process.env.PSTDIO_LOG_TARGETS;
      // Keep diagnostics in the test output without blocking worker shutdown on the shared log lock.
      process.env.PSTDIO_LOG_TARGETS = "stdout";
      try {
        handle = await open();
        try {
          app = handle.app;

          const project = await createJson("/v1/projects", folderProjectInput({ name: "Catalog Project" }));
          projectId = project.id;
          sourcePath = writeExtension(tempRoot, "Ping");

          const enableResponse = await app.request(`/v1/projects/${projectId}/extensions/installed/lab/enable`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              displayName: "Extension Lab",
              extensionId: "pstdio.lab",
              manifest: { id: "pstdio.lab", name: "lab" },
              name: "lab",
              sourceHash: null,
              sourceKind: "local_path",
              sourcePath,
              sourceRef: null,
              version: null,
            }),
          });
          expect(enableResponse.status).toBe(200);
          await run();
        } finally {
          await handle.close();
        }
      } finally {
        if (previousLogTargets === undefined) delete process.env.PSTDIO_LOG_TARGETS;
        else process.env.PSTDIO_LOG_TARGETS = previousLogTargets;
      }
    },
    timeout,
  );

testCatalog(
  "a long command is retired after the drain so new indexes publish",
  async () => {
    const catalog = handle.deps.extensionRuntimeCatalog;
    const read = () => catalog.get(projectId);
    const original = await read();
    const entered = Promise.withResolvers<void>();
    let commandSignal: AbortSignal | undefined;
    const held = runWithRuntimeSnapshot(read, {}, async (_snapshot, signal) => {
      commandSignal = signal;
      entered.resolve();
      await new Promise(() => {});
    }).catch((error: unknown) => error);
    await entered.promise;
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default {
      ${indexDeclaration("title")},
    };`,
    );
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);

    const updated = await read();
    expect(updated.stale).toBeNull();
    expect(updated.generation).toBeGreaterThan(original.generation);
    expect(commandSignal?.reason).toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
    expect(await held).toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
    expect((await (await app.request("/diagnostics/performance")).json()).counters.extensionCatalogWaitMs).toBe(0);
  },
  15000,
);

describe("runtime index replacement", () => {
  testCatalog("a held command can query its old index while a replacement is prepared", async () => {
    const entered = join(tempRoot, "command-entered");
    const release = join(tempRoot, "command-release");
    const writeQuery = (index: string, hold = false) =>
      writeFileSync(
        join(sourcePath, "extension.ts"),
        `export default {
          ${indexDeclaration(index)},
          commands: [{ id: "query", ref: { kind: "command", id: "query" }, title: "Query titles",
            async run(ctx) {
              ${
                hold
                  ? `await Bun.write(${JSON.stringify(entered)}, "");
                while (!(await Bun.file(${JSON.stringify(release)}).exists())) await Bun.sleep(5);`
                  : ""
              }
              return ctx.storage.records.query(${titleQuery(index)});
            }
          }],
        };`,
      );
    const execute = () =>
      createJson(`/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.query/execute`, {});
    writeQuery("old-titles", true);
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    const original = await handle.deps.extensionRuntimeCatalog.ensureReady(projectId);
    expect(original.stale).toBeNull();
    expect(original.runtime.commands.some(({ id }) => id === "pstdio.lab.command.query")).toBe(true);
    const command = execute();

    try {
      for (let attempt = 0; !existsSync(entered) && attempt < 250; attempt++) await Bun.sleep(10);
      expect(existsSync(entered)).toBe(true);

      writeQuery("new-titles");
      await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
      const activation = handle.deps.extensionRuntimeCatalog.get(projectId);
      const first = await Promise.race([activation.then(() => "published"), Bun.sleep(500).then(() => "held")]);
      expect(first).toBe("held");
      writeFileSync(release, "");

      expect((await command).outcome).toMatchObject({ ok: true });
      await activation;
      expect((await execute()).outcome).toMatchObject({ ok: true });
    } finally {
      writeFileSync(release, "");
      await command;
    }
  });

  testCatalog("both metadata endpoints report when they serve a healthy but stale generation", async () => {
    await handle.deps.extensionRuntimeCatalog.get(projectId);
    const fail = async () => {
      throw new Error("Index preparation unavailable");
    };
    const install = usesRecords()
      ? spyOn(handle.deps.recordsService!, "registerKinds").mockImplementation(fail)
      : spyOn(legacyStorage(handle.deps), "installIndexes").mockImplementation(fail);
    handle.deps.extensionRuntimeCatalog.invalidate({ projectId, reason: "runtime_refresh" });

    try {
      for (const surface of ["commands", "ui"]) {
        const response = await app.request(`/v1/projects/${projectId}/extensions/${surface}`);
        expect(response.status).toBe(200);
        const metadata = await response.json();
        expect(metadata.commands).toContainEqual(expect.objectContaining({ id: "pstdio.lab.command.ping" }));
        expect(metadata.diagnostics).toContainEqual(
          expect.objectContaining({ code: "extension_runtime_load_failed", severity: "warning" }),
        );
      }
    } finally {
      install.mockRestore();
    }
  });

  testCatalog("declared indexes are installed locally before a replacement runtime publishes", async () => {
    const title = "Saved before local index installation";
    if (usesRecords()) {
      await handle.deps.extensionRuntimeCatalog.ensureReady(projectId);
      const records = handle.deps.recordsService!.forOwner({ projectId, ownerId: "pstdio.lab" });
      await records.commit({
        operationId: "before-index-install",
        edits: [{ id: "selected", kind: "item", replace: { title } }],
      });
    } else {
      const storage = await legacyStorage(handle.deps).open({
        owner: { workbenchId: projectId, extensionId: "pstdio.lab" },
      });
      await storage.records.commit({
        operationId: "before-index-install",
        edits: [{ recordId: "selected", replace: { title: "Saved before local index installation" } }],
      });
      // A migration received from another device must not skip local index installation.
      await storage.setDataVersion(JSON.stringify(["project", projectId]), 2);
    }
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default {
      ${indexDeclaration("title")},
      commands: [{ id: "query", ref: { kind: "command", id: "query" }, title: "Query titles",
        async run(ctx) { return ctx.storage.records.query(${titleQuery("title")}); }
      }],
    };`,
    );
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    const response = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.query/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ params: {} }),
      },
    );
    expect(response.status).toBe(200);
    expect((await response.json()).outcome).toMatchObject({
      ok: true,
      value: usesRecords()
        ? { rows: [{ id: "selected", value: { title } }] }
        : {
            records: [{ recordId: "selected", fields: { title } }],
            cursor: null,
          },
    });
  });
});

describe("project extension runtime snapshot integration", () => {
  testCatalog("unchanged command and metadata volume reuses one snapshot generation", async () => {
    const warm = await handle.deps.extensionRuntimeCatalog.get(projectId);

    for (let call = 0; call < 2; call += 1) {
      const execute = await app.request(
        `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.ping/execute`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ params: {} }),
        },
      );
      expect(execute.status).toBe(200);
    }
    expect((await app.request(`/v1/projects/${projectId}/extensions/commands`)).status).toBe(200);
    expect((await app.request(`/v1/projects/${projectId}/extensions/appearance`)).status).toBe(200);
    expect((await app.request(`/v1/projects/${projectId}/extensions/ui`)).status).toBe(200);

    // Same object identity: every consumer above read this one published snapshot.
    const after = await handle.deps.extensionRuntimeCatalog.get(projectId);
    expect(after).toBe(warm);
  });

  testCatalog("a source reload publishes the new handlers and then reuses one snapshot", async () => {
    const before = await handle.deps.extensionRuntimeCatalog.get(projectId);

    writeExtension(tempRoot, "Ping v2");
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);

    // A consumer may read between the source change and its webview build. That read publishes,
    // and the build makes the next read refresh the bundle URLs once.
    const after = await handle.deps.extensionRuntimeCatalog.get(projectId);
    expect(after.generation).toBeGreaterThan(before.generation);
    expect(after.generation).toBeLessThanOrEqual(before.generation + 2);
    expect(await handle.deps.extensionRuntimeCatalog.get(projectId)).toBe(after);

    const commands = (await (await app.request(`/v1/projects/${projectId}/extensions/commands`)).json()) as {
      commands: Array<{ id: string; title: string }>;
    };
    expect(commands.commands).toContainEqual(
      expect.objectContaining({ id: "pstdio.lab.command.ping", title: "Ping v2" }),
    );
  });

  testCatalog("reloading unchanged source runs the next call with fresh module state", async () => {
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `let calls = 0;
      export default {
        commands: [{ id: "count", ref: { kind: "command", id: "count" }, title: "Count", run: () => ++calls }],
      };`,
    );
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    const count = async () => {
      const response = await app.request(
        `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.count/execute`,
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ params: {} }) },
      );
      expect(response.status).toBe(200);
      return (await response.json()).outcome.value as number;
    };
    expect(await count()).toBe(1);
    expect(await count()).toBe(2);

    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    expect(await count()).toBe(1);
  });

  testCatalog("reloading one folder leaves the shared worker available to another folder", async () => {
    const body = `let calls = 0;
      export default { commands: [{ id: "ping", ref: { kind: "command", id: "ping" }, title: "Ping",
        run: () => ++calls }] };`;
    writeFileSync(join(sourcePath, "extension.ts"), body);
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    const commandPath = `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.ping/execute`;
    expect((await createJson(commandPath, { params: {} })).outcome.value).toBe(1);

    const other = writeExtension(join(tempRoot, "other"), "Ping");
    writeFileSync(join(other, "extension.ts"), body);
    const diagnostics: Parameters<typeof loadExtensionPackage>[1] = [];
    const loaded = await loadExtensionPackage({ path: other }, diagnostics, {
      extensionApiMode: handle.deps.extensionApiMode,
    });
    expect(diagnostics).toEqual([]);
    expect(loaded!.preparedRevision!.id).toBe(
      (await readAcceptedRevision(sourcePath, handle.deps.extensionApiMode))!.id,
    );
    const [{ run }] = loaded!.definition.commands!;
    expect(await run({} as never, {})).toBe(2);

    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    expect(await run({} as never, {})).toBe(3);
    expect((await createJson(commandPath, { params: {} })).outcome.value).toBe(1);

    writeExtension(tempRoot, "Ping v2");
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    expect((await createJson(commandPath, { params: {} })).outcome.value).toEqual({ ok: true });
    expect(await run({} as never, {})).toBe(4);
  });

  testCatalog("reload replaces the cached runtime wrappers after a definition mismatch", async () => {
    await installCaller();
    const titlePath = join(tempRoot, "title.txt");
    writeFileSync(titlePath, "Before");
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `import { readFileSync } from "node:fs";
        const title = readFileSync(${JSON.stringify(titlePath)}, "utf8");
        export default {
          commands: [{ id: "ping", ref: { kind: "command", id: "ping" }, title, run: () => title }],
          middlewares: [{ id: "guard", ref: { kind: "middleware", id: "guard" },
            command: { kind: "command", extensionId: "pstdio.caller", id: "guarded" },
            run: (ctx) => ctx.commands.continue() }]
        };`,
    );
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    const before = (await readAcceptedRevision(sourcePath, handle.deps.extensionApiMode))!.id;
    await handle.deps.extensionRuntimeCatalog.get(projectId);
    writeFileSync(titlePath, "After");

    const commandPath = `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.ping/execute`;
    const callerCommandPath = `/v1/projects/${projectId}/extensions/commands/pstdio.caller.command.ping/execute`;
    const guardedCommandPath = `/v1/projects/${projectId}/extensions/commands/pstdio.caller.command.guarded/execute`;
    const instances = await handle.deps.extensionService.listProjectExtensionInstances(projectId);
    const lab = instances.find(({ installedSource }) => installedSource.extension_id === "pstdio.lab")!;
    for (const path of [commandPath, callerCommandPath, guardedCommandPath])
      await expectLabReloadRequired(path, lab.instance.id);
    await expectStructuredLabFailure(lab.instance.id);
    await expectOnlyHostReloadDiagnostics();

    const reload = await createJson(`/v1/projects/${projectId}/extensions/${lab.instance.id}/reload`, {});
    expect(reload.status).toBe("loaded");
    expect((await readAcceptedRevision(sourcePath, handle.deps.extensionApiMode))!.id).toBe(before);
    expect((await createJson(commandPath, { params: {} })).outcome).toMatchObject({ ok: true, value: "After" });
    expect((await createJson(callerCommandPath, { params: {} })).outcome).toMatchObject({ ok: true, value: "After" });
    expect((await createJson(guardedCommandPath, { params: {} })).outcome).toMatchObject({ ok: true, value: "ready" });
  });

  testCatalog("toggling extension enablement invalidates only that project's snapshot", async () => {
    const records = await handle.deps.extensionService.listProjectExtensionInstances(projectId);
    const labInstance = records.find((record) => record.installedSource.extension_id === "pstdio.lab");
    expect(labInstance).toBeDefined();

    const before = await handle.deps.extensionRuntimeCatalog.get(projectId);
    expect(before.runtime.commands.map((command) => command.id)).toContain("pstdio.lab.command.ping");

    await handle.deps.extensionService.setProjectExtensionEnabled(labInstance!.instance.id, false);
    const disabled = await handle.deps.extensionRuntimeCatalog.get(projectId);
    expect(disabled).not.toBe(before);
    expect(disabled.runtime.commands).toHaveLength(0);

    await handle.deps.extensionService.setProjectExtensionEnabled(labInstance!.instance.id, true);
    const enabled = await handle.deps.extensionRuntimeCatalog.get(projectId);
    expect(enabled.runtime.commands.map((command) => command.id)).toContain("pstdio.lab.command.ping");
  });
});

testCatalog(
  "reload identifies the enabled instance when projects reach a cached source through different paths",
  async () => {
    const titlePath = join(tempRoot, "alias-title.txt");
    writeFileSync(titlePath, "Before");
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `import { readFileSync } from "node:fs";
      const title = readFileSync(${JSON.stringify(titlePath)}, "utf8");
      export default { commands: [{ id: "ping", ref: { kind: "command", id: "ping" }, title, run: () => title }] };`,
    );
    await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
    await handle.deps.extensionRuntimeCatalog.get(projectId);

    const alias = join(tempRoot, "lab-alias");
    symlinkSync(sourcePath, alias, "junction");
    const second = await createJson("/v1/projects", folderProjectInput({ name: "Project with Alias" }));
    const enabled = await createJson(`/v1/projects/${second.id}/extensions/installed/lab-alias/enable`, {
      displayName: "Extension Lab",
      extensionId: "pstdio.lab",
      manifest: { id: "pstdio.lab", name: "lab" },
      name: "lab",
      sourceHash: null,
      sourceKind: "local_path",
      sourcePath: alias,
      sourceRef: null,
      version: null,
    });
    expect(enabled.instanceId).toBeString();
    await handle.deps.extensionRuntimeCatalog.get(second.id);
    writeFileSync(titlePath, "After");

    const commandPath = `/v1/projects/${second.id}/extensions/commands/pstdio.lab.command.ping/execute`;
    await expectLabReloadRequired(commandPath, enabled.instanceId);
  },
);

testCatalog(
  "a running gateway uses current workspace hooks after a harness reload without changing its own snapshot",
  async () => {
    const catalog = handle.deps.extensionRuntimeCatalog;
    const read = () => catalog.get(projectId);
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const held = runWithRuntimeSnapshot(read, {}, async (original) => {
      started.resolve();
      await resume.promise;
      expect(await read()).toBe(original);
      for (const event of ["workspace.provision", "workspace.ready"]) {
        const outcome = await fireExtensionEvent(handle.deps, projectId, event, {});
        expect(outcome.diagnostics?.[0]?.message).toContain(`updated ${event}`);
      }
      expect(await read()).toBe(original);
    });
    await started.promise;
    try {
      writeFileSync(
        join(sourcePath, "extension.ts"),
        `export default {
      ${usesRecords() ? "storage:{kinds:{item:{}}}," : ""}
      hooks: ["workspace.provision","workspace.ready"].map((id,i)=>({
      id:"hook"+i, ref:{kind:"hook",id:"hook"+i},event:{extensionId:"pstdio",kind:"event",id},
      run(){throw new Error("updated "+id)}
    })) };`,
      );
      await handle.deps.extensionService.reloadInstalledSourceBySourcePath(sourcePath);
      expect((await read()).stale).toBeNull();
    } finally {
      resume.resolve();
      await held;
    }
  },
  15000,
);
