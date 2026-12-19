import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineCommand } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  createExtensionInstancesDBService,
  createInstalledExtensionSourcesDBService,
  createSqliteCoreServices,
  createSqliteProjectsAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import type { LoadedExtensionSource } from "pstdio-extensions";
import { stopExtensionPreparation } from "pstdio-extensions";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";

const workflow = {
  completedStatusIds: ["done"],
  blockedStatusIds: [],
  activeStatusIds: [],
  mergeTargetStatusId: null,
};
const fixture = async (onPublish?: () => void) => {
  const home = mkdtempSync(join(tmpdir(), "runtime-record-storage-"));
  writeFileSync(join(home, "package.json"), "{}");
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  const projectService = createSqliteProjectsAppService(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const installed = local.extensions.register({
    install_name: "planner",
    extension_id: "pstdio.planner",
    display_name: "Planner",
    source_kind: "local_path",
    source_path: home,
    source_hash: "fixture-source-v1",
  });
  local.extensions.enable("p", installed.id);
  const instances = createExtensionInstancesDBService(connection.db);
  const installedSources = createInstalledExtensionSourcesDBService(connection.db);
  const source: LoadedExtensionSource = {
    sourcePath: join(home, "extension.ts"),
    packagePath: home,
    sourceKind: "local_path",
    extensionApiMode: recordsExtensionApi,
    manifest: {
      id: "pstdio.planner",
      name: "planner",
      displayName: "Planner",
      publisher: "pstdio",
      version: "1.0.0",
      main: "./extension.ts",
      enginesPstdio: "^0.7.0",
    },
    definition: {
      storage: {
        kinds: { task: { indexes: [{ orderBy: ["position"] }] } },
        readModels: [
          {
            id: "tasks",
            version: 1,
            models: {
              task: { kinds: ["task"], fields: { position: { type: "string", role: "key", path: ["position"] } } },
            },
            plans: { all: { model: "task", fields: ["position"], orderBy: [{ field: "position", direction: "asc" }] } },
          },
        ],
      },
      settings: {
        properties: { "workflow.statuses": { type: "object", scope: "project", default: structuredClone(workflow) } },
      },
    },
  };
  const catalog = createProjectExtensionRuntimeCatalog({
    extensionApiMode: recordsExtensionApi,
    projectService,
    workspaceService: { getDefault: async () => null, list: async () => [] },
    extensionService: {
      listEnabledSourcesForProject: async (projectId) => {
        const rows = await instances.list({ scope_type: "project", scope_id: projectId });
        return Promise.all(
          rows
            .filter((row) => row.enabled)
            .map(async (instance) => ({
              instance,
              installedSource: (await installedSources.get(instance.installed_extension_id))!,
            })),
        );
      },
    },
    loadSources: async () => ({ sources: [source], diagnostics: [] }),
    observer: { onPublish },
  });
  return {
    source,
    catalog,
    installed,
    async close() {
      await stopExtensionPreparation();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};

test("the actual runtime owns normalized record/settings copies without replacing the loader definition", async () => {
  const f = await fixture();
  try {
    const snapshot = await f.catalog.get("p");
    expect(snapshot.runtime.extensions[0]?.definition).toBe(f.source.definition);
    const expected = {
      extensionId: "pstdio.planner",
      extensionInstanceId: `project-extension:${JSON.stringify(["p", f.installed.id])}`,
      installedExtensionId: f.installed.id,
      kinds: { task: { indexes: [{ orderBy: ["position"] }] } },
      bundles:
        f.source.definition.storage && "readModels" in f.source.definition.storage
          ? structuredClone(f.source.definition.storage.readModels)
          : undefined,
      settingsContext: {
        extensionId: "pstdio.planner",
        definitions: [{ key: "workflow.statuses", type: "object", scope: "project", default: workflow }],
      },
    };
    expect(snapshot).toMatchObject({ recordStorage: [expected] });
    const storage = f.source.definition.storage;
    if (!storage || !("readModels" in storage)) throw new Error("Expected the fixture's records declaration");
    storage.readModels![0]!.models.task!.fields.position!.path = ["edited-after-load"];
    f.source.definition.settings!.properties["workflow.statuses"]!.default = { completedStatusIds: ["changed"] };
    expect(snapshot).toMatchObject({ recordStorage: [expected] });
    expect(Object.isFrozen(Reflect.get(snapshot, "recordStorage"))).toBe(true);
  } finally {
    await f.close();
  }
});

test("an invalid record declaration retains the cold catalog's existing per-extension diagnostic", async () => {
  const f = await fixture();
  try {
    const storage = f.source.definition.storage;
    if (!storage || !("readModels" in storage)) throw new Error("Expected the fixture's records declaration");
    storage.readModels![0]!.models.task!.kinds = ["undeclared-kind"];
    const snapshot = await f.catalog.get("p");
    expect(snapshot.runtime.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "error",
        extensionId: "pstdio.planner",
        metadata: { key: "storage" },
      }),
    );
    expect(snapshot.recordStorage).toEqual([]);
  } finally {
    await f.close();
  }
});

test("an accepted setting default that cannot enter a JSON model context stays unchanged and unavailable to models", async () => {
  const f = await fixture();
  try {
    // JS extensions reach the same runtime normalizer without the SDK's static JSON type check.
    Reflect.set(f.source.definition.settings!.properties["workflow.statuses"]!, "default", { optional: undefined });
    const snapshot = await f.catalog.get("p");
    expect<unknown>(snapshot.runtime.settings[0]?.contribution.default).toEqual({ optional: undefined });
    expect(snapshot.recordStorage).toEqual([]);
  } finally {
    await f.close();
  }
});

test("a valid records extension without storage has an explicit empty owned declaration", async () => {
  const f = await fixture();
  try {
    f.source.definition.storage = undefined;
    const snapshot = await f.catalog.get("p");
    expect(snapshot.recordStorage).toEqual([
      expect.objectContaining({ extensionId: "pstdio.planner", kinds: {}, bundles: [] }),
    ]);
  } finally {
    await f.close();
  }
});

test("ordinary setting options without command parameters retain their owned declaration", async () => {
  const f = await fixture();
  try {
    const choices = defineCommand({ id: "choices", title: "Choices", run: async () => [] });
    f.source.definition.commands = [choices];
    f.source.definition.settings!.properties.branch = {
      type: "string",
      scope: "project",
      default: "main",
      options: { command: choices.ref, valueField: "id", labelField: "label" },
    };
    const snapshot = await f.catalog.get("p");
    expect(snapshot.runtime.diagnostics).toEqual([]);
    expect(snapshot.recordStorage).toHaveLength(1);
    expect(snapshot.recordStorage?.[0]?.settingsContext.definitions).toContainEqual(
      expect.objectContaining({
        key: "branch",
        options: { commandId: "pstdio.planner.command.choices", valueField: "id", labelField: "label" },
      }),
    );
  } finally {
    await f.close();
  }
});

test("a failed postcommit runtime observer does not turn the committed snapshot into a stale fallback", async () => {
  const f = await fixture(() => {
    throw new Error("Runtime observer interrupted");
  });
  try {
    const snapshot = await f.catalog.get("p");
    expect(snapshot.stale).toBeNull();
    expect(f.catalog.readPublishedSnapshot("p")).toBe(snapshot);
  } finally {
    await f.close();
  }
});
