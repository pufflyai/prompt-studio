import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import * as extensions from "pstdio-extensions";
import {
  acceptPreparedRevision,
  loadExtensionSources,
  prepareExtensionRevision,
  stopExtensionPreparation,
} from "pstdio-extensions";
import { preparedCacheRoot } from "pstdio-extensions/prepared-cache";
import { acquireFileMutationLock, isProcessAlive } from "pstdio-paths";
import { EventBus } from "../sync/event-bus";
import { subscribeExtensionEnablementInvalidation } from "./extension-enablement-invalidation";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import { createExtensionSourceCache } from "./project-extension-runtime-sources";
import { runWithRuntimeSnapshot } from "./project-runtime-execution";

const tempDirs: string[] = [];
let previousPstdioHome: string | undefined;

test("prepares uncached runtime inputs once on a new host", async () => {
  const path = createTempDir();
  writeRuntimeExtension(path, "fresh");
  const check = spyOn(extensions, "inspectExtensionLoadKey");
  try {
    const cache = createExtensionSourceCache({});
    const source = await cache.load({ source_path: path, source_kind: "local_path" });
    expect(source?.source.preparedRevision?.loadKey).toBeTruthy();
    expect(check).not.toHaveBeenCalled();
  } finally {
    check.mockRestore();
    await stopExtensionPreparation();
  }
});

for (const scenario of ["cached inspection", "first inspection", "failed inspection"] as const)
  test(`an adopted source replaces an older in-flight ${scenario}`, async () => {
    const path = createTempDir();
    writeRuntimeExtension(path, "old");
    const cache = createExtensionSourceCache({});
    const row = { source_path: path, source_kind: "git" as const };
    const captured = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    try {
      const first = await prepareExtensionRevision(path, { extensionApiMode: legacyExtensionApi });
      await acceptPreparedRevision(path, first);
      if (scenario !== "first inspection") await cache.load(row);
      const read = extensions.readAcceptedRevision;
      let blocked = false;
      const check = spyOn(extensions, "readAcceptedRevision").mockImplementation(async (target, mode) => {
        const accepted = await read(target, mode);
        if (!blocked) {
          blocked = true;
          expect(accepted?.id).toBe(first.id);
          captured.resolve();
          await resume.promise;
          if (scenario === "failed inspection") throw new Error("Older inspection interrupted");
        }
        return accepted;
      });
      cache.recheck(path);
      const priorRead = cache.load(row);
      const priorOutcome = priorRead.catch(() => null);
      try {
        await Promise.race([
          captured.promise,
          priorRead.then(() => {
            throw new Error("The older inspection was not held");
          }),
        ]);
        writeRuntimeExtension(path, "new");
        await acceptPreparedRevision(
          path,
          await prepareExtensionRevision(path, { extensionApiMode: legacyExtensionApi }),
        );
        if (scenario === "first inspection") cache.recheckAll();
        else cache.recheck(path);
        const upgraded = cache.load(row);
        resume.resolve();
        expect((await upgraded)?.source.definition.commands?.[0]?.id).toBe("new");
        expect((await cache.load(row))?.source.definition.commands?.[0]?.id).toBe("new");
      } finally {
        resume.resolve();
        await priorOutcome;
        check.mockRestore();
      }
    } finally {
      await stopExtensionPreparation();
    }
  });

test("refreshes an incompatible tool's displayed identity without importing its code", async () => {
  const path = createTempDir();
  writeRuntimeExtension(path, "hello");
  const packagePath = join(path, "package.json");
  const manifest = { ...JSON.parse(readFileSync(packagePath, "utf8")), engines: { pstdio: "^999.0.0" } };
  writeFileSync(packagePath, JSON.stringify(manifest));
  writeFileSync(join(path, "extension.ts"), 'throw new Error("Unsupported code executed");');
  const cache = createExtensionSourceCache({});
  const row = { source_path: path, source_kind: "local_path" as const };
  try {
    const initial = await cache.load(row);
    expect(initial?.source.manifest.version).toBe("1.0.0");
    writeFileSync(
      packagePath,
      JSON.stringify({ ...manifest, version: "2.0.0", displayName: "Renamed tool", description: "Updated identity" }),
    );
    cache.recheck(path);
    const refreshed = await cache.load(row);
    expect(refreshed?.source.manifest).toMatchObject({
      version: "2.0.0",
      displayName: "Renamed tool",
      description: "Updated identity",
    });
    expect(refreshed?.source.definition).toEqual({});
    expect(refreshed?.diagnostics).toContainEqual(
      expect.objectContaining({ code: "extension_manifest_unsupported_api_version" }),
    );
  } finally {
    await stopExtensionPreparation();
  }
});

const createTempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "pstdio-runtime-catalog-sources-"));
  tempDirs.push(dir);
  return dir;
};

const writeRuntimeExtension = (root: string, commandName: string, options: { broken?: boolean } = {}) => {
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "hello",
      version: "1.0.0",
      displayName: "Hello",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    }),
  );
  const body = options.broken
    ? `throw new Error("broken source");`
    : `export default {
  commands: [{
    id: ${JSON.stringify(commandName)},
    ref: { kind: "command", id: ${JSON.stringify(commandName)} },
    title: ${JSON.stringify(commandName)},
    run: async () => undefined,
  }],
};`;
  writeFileSync(join(root, "extension.ts"), body);
};

type SourceRows = Array<{
  instance: { id: string; namespace: string; enabled: boolean };
  installedSource: {
    id: string;
    extension_id: string;
    source_kind: "local_path" | "git";
    source_path: string;
    status: string;
  };
}>;

const sourceRow = (input: {
  id: string;
  extensionId: string;
  kind?: "local_path" | "git";
  path: string;
  status?: string;
}) => ({
  instance: { id: `${input.id}-instance`, namespace: "hello", enabled: true },
  installedSource: {
    id: input.id,
    extension_id: input.extensionId,
    source_kind: input.kind ?? ("local_path" as const),
    source_path: input.path,
    status: input.status ?? "loaded",
  },
});

const createCatalog = (input: {
  sources: () => SourceRows;
  repos?: Array<{ id: string; path: string }>;
  countImport?: (path: string) => void;
}) =>
  createProjectExtensionRuntimeCatalog({
    extensionService: { listEnabledSourcesForProject: async () => input.sources() } as never,
    projectService: { get: async (id: string) => ({ id, name: "Project One", shorthand: "PO" }) } as never,
    workspaceService: {
      list: async () => [],
      getDefault: async () => (input.repos?.[0] ? { root_path: input.repos[0].path } : null),
    } as never,
    loadSources: async (options) => {
      input.countImport?.(options?.extensionPackages?.[0]?.path ?? "");
      return loadExtensionSources(options);
    },
  });

beforeEach(() => {
  previousPstdioHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(createTempDir(), "pstdio-home");
});

afterEach(() => {
  if (previousPstdioHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousPstdioHome;
  previousPstdioHome = undefined;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("project extension runtime catalog with real sources", () => {
  test("repeated project reads reuse one module import per source", async () => {
    const path = join(createTempDir(), "counter");
    writeRuntimeExtension(path, "count");
    let imports = 0;
    const catalog = createCatalog({
      sources: () => [sourceRow({ id: "counter", extensionId: "pstdio.hello", path })],
      countImport: () => {
        imports += 1;
      },
    });

    const first = await catalog.get("p1");
    const second = await catalog.get("p1");

    expect(first.runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.count"]);
    expect(second).toBe(first);
    expect(imports).toBe(1);
  });

  test("an adopted source is imported once on the next read while a maintenance lock release is pending", async () => {
    const path = join(createTempDir(), "counter");
    writeRuntimeExtension(path, "count");
    let imports = 0;
    let released: Promise<void> | undefined;
    const catalog = createCatalog({
      sources: () => [sourceRow({ id: "counter", extensionId: "pstdio.hello", path })],
      countImport: () => {
        imports += 1;
        if (imports !== 2) return;
        // A retiring worker's exit callback needs a host event-loop turn to release ownership.
        const release = acquireFileMutationLock(join(preparedCacheRoot(), "maintenance"));
        released = new Promise<void>((resolve) => {
          setImmediate(() => {
            release();
            resolve();
          });
        });
      },
    });

    await catalog.get("p1");
    writeRuntimeExtension(path, "recount");
    await acceptPreparedRevision(path, await prepareExtensionRevision(path, { extensionApiMode: legacyExtensionApi }));
    catalog.invalidate({ sourcePath: path, reason: "source_changed" });
    const second = await catalog.get("p1").finally(() => released);
    const third = await catalog.get("p1");

    expect(released).toBeDefined();
    expect(second.generation).toBe(2);
    expect(second.runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.recount"]);
    expect(third).toBe(second);
    expect(imports).toBe(2);
  });

  test("an invalidated but unchanged source keeps its module import", async () => {
    const path = join(createTempDir(), "counter");
    writeRuntimeExtension(path, "count");
    let imports = 0;
    const catalog = createCatalog({
      sources: () => [sourceRow({ id: "counter", extensionId: "pstdio.hello", path })],
      countImport: () => {
        imports += 1;
      },
    });

    const first = await catalog.get("p1");
    catalog.invalidate({ sourcePath: path, reason: "source_changed" });
    catalog.invalidate({ reason: "runtime_refresh" });
    const second = await catalog.get("p1");

    expect(second.generation).toBe(2);
    expect(second.runtime.commands[0]?.run).toBe(first.runtime.commands[0]?.run);
    expect(imports).toBe(1);
  });

  test("passes installed source kind and repo roots into normalization", async () => {
    const root = createTempDir();
    const globalPath = join(root, "global-hello");
    const repoPath = join(root, "repo");
    const localPath = join(repoPath, ".pstdio", "extensions", "hello");
    writeRuntimeExtension(globalPath, "global");
    writeRuntimeExtension(localPath, "local");

    const catalog = createCatalog({
      sources: () => [
        sourceRow({ id: "global-source", extensionId: "pstdio.hello", kind: "git", path: globalPath }),
        sourceRow({ id: "local-source", extensionId: "pstdio.hello", path: localPath }),
      ],
      repos: [{ id: "repo-1", path: repoPath }],
    });

    const snapshot = await catalog.get("project-1");

    expect(snapshot.project).toEqual({ id: "project-1", name: "Project One", shorthand: "PO" });
    expect(snapshot.runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.local"]);
    expect(snapshot.runtime.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "extension_overridden_by_local",
    );
  });

  test("skips enabled sources whose package manifest was removed", async () => {
    const root = createTempDir();
    const healthyPath = join(root, "healthy");
    const stalePath = join(root, "gone");
    writeRuntimeExtension(healthyPath, "healthy");
    mkdirSync(stalePath, { recursive: true });

    const catalog = createCatalog({
      sources: () => [
        sourceRow({ id: "healthy-source", extensionId: "pstdio.hello", path: healthyPath }),
        sourceRow({ id: "stale-source", extensionId: "pstdio.gone", path: stalePath }),
      ],
    });

    const snapshot = await catalog.get("p1");

    expect(snapshot.runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.healthy"]);
    expect(snapshot.runtime.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      "extension_manifest_not_found",
    );
  });

  // Replacing an install renames the directory away for an instant. Dropping it from the
  // snapshot tells every consumer the extension is gone, and the views it owns are torn
  // down instead of refreshed.
  test("keeps the last healthy contributions while a source is being replaced", async () => {
    const root = createTempDir();
    const path = join(root, "reloading");
    writeRuntimeExtension(path, "healthy");

    const catalog = createCatalog({
      sources: () => [sourceRow({ id: "reloading-source", extensionId: "pstdio.hello", path })],
    });

    expect((await catalog.get("p1")).runtime.commands.map((command) => command.id)).toEqual([
      "pstdio.hello.command.healthy",
    ]);

    rmSync(join(path, "package.json"));
    catalog.invalidate({ sourcePath: path, reason: "source_changed" });

    expect((await catalog.get("p1")).runtime.commands.map((command) => command.id)).toEqual([
      "pstdio.hello.command.healthy",
    ]);
    const restarted = createCatalog({
      sources: () => [sourceRow({ id: "reloading-source", extensionId: "pstdio.hello", path })],
    });
    expect((await restarted.get("p1")).runtime.commands.map((command) => command.id)).toEqual([
      "pstdio.hello.command.healthy",
    ]);
  });

  // An adopted revision remains authoritative even if a later status write reports failure.
  test("serves the commands a source declares now, not the ones a failed refresh recorded", async () => {
    const root = createTempDir();
    const path = join(root, "renamed-command");
    writeRuntimeExtension(path, "getConfig");
    let status = "loaded";

    const catalog = createCatalog({
      sources: () => [sourceRow({ id: "renamed-source", extensionId: "pstdio.hello", path, status })],
    });

    expect((await catalog.get("p1")).runtime.commands.map((command) => command.id)).toEqual([
      "pstdio.hello.command.getConfig",
    ]);

    writeRuntimeExtension(path, "config.get");
    await acceptPreparedRevision(path, await prepareExtensionRevision(path, { extensionApiMode: legacyExtensionApi }));
    status = "error";
    catalog.invalidate({ sourcePath: path, reason: "source_changed" });

    expect((await catalog.get("p1")).runtime.commands.map((command) => command.id)).toEqual([
      "pstdio.hello.command.config.get",
    ]);
  });

  test("a broken source publishes with empty contributions and its import diagnostic", async () => {
    const root = createTempDir();
    const healthyPath = join(root, "healthy");
    const brokenPath = join(root, "broken");
    writeRuntimeExtension(healthyPath, "healthy");
    writeRuntimeExtension(brokenPath, "never", { broken: true });

    const catalog = createCatalog({
      sources: () => [
        sourceRow({ id: "healthy-source", extensionId: "pstdio.hello", path: healthyPath }),
        sourceRow({ id: "broken-source", extensionId: "pstdio.broken", path: brokenPath }),
      ],
    });

    const snapshot = await catalog.get("p1");

    expect(snapshot.generation).toBe(1);
    expect(snapshot.stale).toBeNull();
    expect(snapshot.runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.healthy"]);
    expect(snapshot.runtime.diagnostics.map((diagnostic) => diagnostic.code)).toContain("extension_import_failed");
  });

  test("installed-source inspection shares the project source cache", async () => {
    const path = join(createTempDir(), "counter");
    writeRuntimeExtension(path, "count");
    let imports = 0;
    const catalog = createCatalog({
      sources: () => [sourceRow({ id: "counter", extensionId: "pstdio.hello", path })],
      countImport: () => {
        imports += 1;
      },
    });

    await catalog.get("p1");
    const runtime = await catalog.getSourcesRuntime([{ source_path: path, source_kind: "local_path" }]);

    expect(runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.count"]);
    expect(imports).toBe(1);
  });
});

test("a storage folder conflict does not stop the project's extensions from loading", async () => {
  const path = join(createTempDir(), "hello");
  writeRuntimeExtension(path, "greet");
  const repo = createTempDir();
  mkdirSync(join(repo, ".pstdio/extension-storage/hello"), { recursive: true });
  mkdirSync(join(repo, ".pstdio/extension-storage/pstdio.hello"), { recursive: true });
  const catalog = createCatalog({
    sources: () => [sourceRow({ id: "hello", extensionId: "pstdio.hello", path })],
    repos: [{ id: "repo", path: repo }],
  });

  const snapshot = await catalog.get("p1");

  expect(snapshot.runtime.commands.map((command) => command.id)).toEqual(["pstdio.hello.command.greet"]);
});

test("a conflict-gated source cannot fall back to retained code while its folder is unavailable", async () => {
  const root = createTempDir();
  writeRuntimeExtension(root, "hello");
  const cache = createExtensionSourceCache({});
  const source = { source_kind: "local_path", source_path: root };
  expect(await cache.collect([{ installedSource: source }] as never)).toHaveLength(1);
  rmSync(join(root, "package.json"));
  expect(
    await cache.collect([
      { installedSource: { ...source, last_error_json: { code: "extension_identity_conflict" } } },
    ] as never),
  ).toEqual([]);
});

test.each([
  "upgrade",
  "rollback",
  "deletion",
])("a deferred project keeps its backend through a shared %s", async (scenario) => {
  const path = createTempDir();
  const writeVersion = (version: string) => {
    writeRuntimeExtension(path, "read");
    writeFileSync(
      join(path, "extension.ts"),
      `export default {
      commands: [{ id: "read", ref: { kind: "command", id: "read" }, title: "Read",
        run: () => ({ version: "${version}", pid: process.pid }) }],
    };`,
    );
  };
  writeVersion("old");
  let blocked = false;
  const catalog = createProjectExtensionRuntimeCatalog({
    extensionService: {
      listEnabledSourcesForProject: async () => [sourceRow({ id: "hello", extensionId: "pstdio.hello", path })],
    } as never,
    projectService: { get: async (id: string) => ({ id, name: "Project", shorthand: "PS" }) } as never,
    workspaceService: { list: async () => [], getDefault: async () => null } as never,
    extensionStorageService: {
      installIndexes: async (entries) => {
        if (blocked && entries[0]?.owner.workbenchId === "busy") throw new Error("Index replacement deferred");
      },
    },
  });
  const read = async (id: string) =>
    runWithRuntimeSnapshot(
      () => catalog.get(id),
      {},
      async ({ runtime }) => {
        const command = runtime.extensions[0]!.definition.commands![0]!;
        return (command.run as () => Promise<{ version: string; pid: number }>)();
      },
    );
  try {
    const original = await prepareExtensionRevision(path, { extensionApiMode: legacyExtensionApi });
    await acceptPreparedRevision(path, original);
    const old = await read("busy");
    expect(await read("ready")).toEqual(old);
    writeVersion("new");
    const replacement = await prepareExtensionRevision(path, { extensionApiMode: legacyExtensionApi });
    await acceptPreparedRevision(path, replacement);
    blocked = true;
    catalog.invalidate({ sourcePath: path, reason: "source_changed" });
    const upgraded = await read("ready");
    expect(upgraded.version).toBe("new");
    expect(upgraded.pid).not.toBe(old.pid);
    expect((await catalog.get("busy")).stale).not.toBeNull();
    expect(await read("busy")).toEqual(old);
    expect(await read("ready")).toEqual(upgraded);

    if (scenario === "deletion") {
      const eventBus = new EventBus();
      subscribeExtensionEnablementInvalidation({ eventBus, invalidate: catalog.invalidate });
      await runWithRuntimeSnapshot(
        () => catalog.get("busy"),
        {},
        async ({ runtime }) => {
          eventBus.emit("projects", "delete", { id: "busy" });
          expect(await read("ready")).toEqual(upgraded);
          const command = runtime.extensions[0]!.definition.commands![0]!;
          expect(await (command.run as () => Promise<unknown>)()).toEqual(old);
        },
      );
      for (let attempt = 0; attempt < 150 && isProcessAlive(old.pid); attempt++) await Bun.sleep(10);
      expect(isProcessAlive(old.pid)).toBe(false);
      expect(await read("ready")).toEqual(upgraded);
      return;
    }
    blocked = false;
    const deferred = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const pending = runWithRuntimeSnapshot(
      () => catalog.get("ready"),
      {},
      async () => {
        started.resolve();
        await deferred.promise;
        return read("ready");
      },
    );
    try {
      await started.promise;
      if (scenario === "rollback") {
        await acceptPreparedRevision(path, original);
        catalog.invalidate({ sourcePath: path, reason: "source_changed" });
        expect(await read("ready")).toEqual(old);
        expect(await read("busy")).toEqual(old);
      } else {
        expect(await read("busy")).toEqual(upgraded);
      }
    } finally {
      deferred.resolve();
      expect(await pending).toEqual(upgraded);
    }
    const current = scenario === "rollback" ? old : upgraded;
    const replaced = scenario === "rollback" ? upgraded : old;
    expect(await read("ready")).toEqual(current);
    for (let attempt = 0; attempt < 150 && isProcessAlive(replaced.pid); attempt++) await Bun.sleep(10);
    expect(isProcessAlive(replaced.pid)).toBe(false);

    if (scenario === "upgrade") {
      // Republish a cached revision without invoking it. Its previous process
      // already stopped, and a second upgrade overtakes the first call.
      await acceptPreparedRevision(path, original);
      catalog.invalidate({ sourcePath: path, reason: "source_changed" });
      expect((await catalog.get("busy")).stale).toBeNull();
      await acceptPreparedRevision(path, replacement);
      blocked = true;
      catalog.invalidate({ sourcePath: path, reason: "source_changed" });
      expect(await read("ready")).toEqual(upgraded);
      expect((await read("busy")).version).toBe("old");
    }
  } finally {
    await extensions.closeBackendWorkers();
    await stopExtensionPreparation();
  }
});
