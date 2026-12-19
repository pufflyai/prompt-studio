import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import {
  createExtensionInstancesDBService,
  createSqliteCoreServices,
  createSqliteExtensionSettingsAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { normalizeExtensionSources } from "pstdio-extensions";
import { ownRuntimeRecordStorage } from "../../features/extensions/project-runtime-record-storage";
import { EventBus } from "../../features/sync/event-bus";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createPersonalIdentity } from "../personal-history/identity";
import type { RecordModelInputCaptureContext } from "../records/read-model-input-context";
import { createAppRecordsServices } from "../records/service";

const workflow = {
  completedStatusIds: ["actual-default-completed"],
  blockedStatusIds: [],
  activeStatusIds: [],
  mergeTargetStatusId: null,
};
const bundle: RecordReadModelBundle = {
  id: "tasks",
  version: 1,
  inputs: {
    workflow: { type: "object", source: { setting: "workflow.statuses" } },
    request: { type: "string", source: "parameter", optional: true },
  },
  models: { task: { kinds: ["task"], fields: { position: { type: "string", role: "key", path: ["position"] } } } },
  plans: { all: { model: "task", fields: ["position"], orderBy: [{ field: "position", direction: "asc" }] } },
};
const owner = { projectId: "p", ownerId: "pstdio.planner" };
const key = {
  scope: "project",
  scopeId: "p",
  projectId: "p",
  extensionId: owner.ownerId,
  key: "setting:workflow.statuses",
};
const fixture = async () => {
  const home = mkdtempSync(join(tmpdir(), "setting-model-inputs-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const installed = local.extensions.register({
    install_name: "planner",
    extension_id: owner.ownerId,
    display_name: "Planner",
    source_kind: "local_path",
    source_path: home,
  });
  local.extensions.enable("p", installed.id);
  const instance = (await createExtensionInstancesDBService(connection.db).list({ scope_id: "p" }))[0]!;
  const runtime = normalizeExtensionSources([
    {
      packagePath: home,
      sourcePath: join(home, "extension.ts"),
      sourceKind: "local_path",
      extensionApiMode: recordsExtensionApi,
      manifest: {
        id: owner.ownerId,
        name: "planner",
        publisher: "pstdio",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: "^0.7.0",
      },
      definition: {
        storage: { kinds: { task: {} }, readModels: [bundle] },
        settings: { properties: { "workflow.statuses": { type: "object", scope: "project", default: workflow } } },
      },
    },
  ]);
  const owned = ownRuntimeRecordStorage("p", runtime, [{ instance, installedSource: installed }])[0]!;
  const identity = createPersonalIdentity({
    account: {
      watch: () => () => {},
      status: async () => ({ login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null }),
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  await identity.read();
  const services = createAppRecordsServices({ home, storageRoot: join(home, "storage"), deviceId: "device", local });
  const store = createSqliteExtensionSettingsAppService(connection.db, services.core.preferences);
  const context: RecordModelInputCaptureContext = {
    runtimeRevision: { source: owned.fingerprint },
    settingsContext: owned.settingsContext,
    async readModel() {
      throw new Error("Setting capture must not read a model source");
    },
  };
  let reads = 0;
  const get = local.preferences.get;
  local.preferences.get = (input) => {
    reads++;
    return get(input);
  };
  return {
    ...services,
    store,
    identity,
    context,
    port: () => services.core.settingModelInputs({ identity, store }),
    get reads() {
      return reads;
    },
    set: (value: typeof workflow) =>
      services.core.preferences.set({
        ...key,
        sync: "device",
        value: { value, created_at: "2026-12-01T00:00:00.000Z" },
      }),
    async close() {
      await services.records.close();
      await identity.close();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};

test("the actual model setting port carries the same owned workflow object and checks metadata after device ABA", async () => {
  const f = await fixture();
  try {
    const port = f.port();
    const captured = await port.capture({ owner, bundle, parameters: { request: "caller" }, context: f.context });
    expect(captured.parameters).toEqual({ request: "caller", workflow });
    expect(JSON.stringify(captured.revision)).not.toContain("actual-default-completed");
    const before = f.reads;
    expect(port.check(owner, captured.revision)).toBeUndefined();
    expect(f.reads).toBe(before);
    await f.set({ ...workflow, completedStatusIds: ["another"] });
    await f.set(workflow);
    expect(() => port.check(owner, captured.revision)).toThrow();
    const next = await port.capture({ owner, bundle, parameters: {}, context: f.context });
    expect(next.parameters.workflow).toEqual(workflow);
    await captured.close();
    await next.close();
  } finally {
    await f.close();
  }
});

test("the model setting port refuses a missing same-runtime setting context", async () => {
  const f = await fixture();
  try {
    const port = f.port();
    const context = { ...f.context, settingsContext: undefined };
    await expectRejection(port.capture({ owner, bundle, parameters: {}, context })).toMatchObject({
      code: "model_source_changed",
    });
    expect(() => port.watch(owner, bundle, () => {}, context)).toThrow();
  } finally {
    await f.close();
  }
});

test("the model setting watch reads updates through its retained context", async () => {
  const f = await fixture();
  let stop = () => {};
  try {
    const port = f.port();
    const ready = Promise.withResolvers<Awaited<ReturnType<typeof port.capture>>>();
    stop = port.watch(
      owner,
      bundle,
      () => {
        void port.capture({ owner, bundle, parameters: {}, context: f.context }).then(ready.resolve, ready.reject);
      },
      f.context,
    );
    const next = { ...workflow, completedStatusIds: ["stored-completed"] };
    await f.set(next);
    const captured = await ready.promise;
    expect(captured.parameters.workflow).toEqual(next);
    await captured.close();
  } finally {
    stop();
    await f.close();
  }
});
