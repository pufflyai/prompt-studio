import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pst-api-contracts/extension-host";
import { storageRecordId } from "pst-sync/records";
import { createTestDocumentStorage } from "../../test-utils/create-test-document-storage";
import { createTestExtensionProcessOwners } from "../../test-utils/create-test-extension-process-owners";
import { createExtensionProbe } from "../../test-utils/extension-probe";
import { assignDeviceAutomation } from "./device-automations";
import { createExtensionScheduler } from "./extension-scheduler";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import { createTestCronDriver } from "./scheduler/testing";

const tempRoots: string[] = [];
const processOwners: ReturnType<typeof createTestExtensionProcessOwners>[] = [];
// The scheduled command runs in a worker; it reports each call to the test's current state.
const probe = createExtensionProbe();
type ScheduleState = { calls: unknown[]; blocker?: Promise<void> };
const observe = (state: ScheduleState) => {
  const started = Promise.withResolvers<void>();
  probe.answer(async (call) => {
    state.calls.push(call);
    started.resolve();
    await state.blocker;
  });
  return started.promise;
};
afterAll(() => probe.stop());
const schedulers: Array<{ dispose: () => Promise<void> }> = [];

const createTempRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-extension-scheduler-test-"));
  tempRoots.push(root);
  return root;
};

// Cold extension setup and dispatch share the test deadline. Observe the first
// registration directly so the test never needs to trigger another catalog read.
const scheduleTestTimeout = 15_000;
const createObservedCron = () => {
  const cron = createTestCronDriver();
  const registered = Promise.withResolvers<void>();
  const factory: typeof cron.factory = (...args) => {
    const handle = cron.factory(...args);
    registered.resolve();
    return handle;
  };
  return {
    ...cron,
    factory,
    async waitForRegistration() {
      await registered.promise;
      expect(cron.size()).toBe(1);
    },
  };
};

const writeScheduledExtension = (
  options: { scheduleDisabled?: boolean; workspaceId?: string; deviceRecordKey?: string } = {},
) => {
  const root = createTempRoot();
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "lab",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      type: "module",
    }),
  );
  writeFileSync(
    join(root, "extension.ts"),
    `
      export default {
        commands: [
          {
            id: "heartbeat",
            ref: { kind: "command", id: "heartbeat" },
            title: "Heartbeat",
            async run(ctx, commandParams) {
              ${probe.call("{ source: ctx.source, metadata: ctx.invocation.metadata, params: commandParams }")};
            },
          },
        ],
        schedules: [
          {
            id: "heartbeat",
            ref: { kind: "schedule", id: "heartbeat" },
            title: "Heartbeat",
            schedule: "* * * * *",
            command: { kind: "command", id: "heartbeat" },
            workspaceId: ${JSON.stringify(options.workspaceId)},
            deviceRecordKey: ${JSON.stringify(options.deviceRecordKey)},
            params: { from: "schedule" },${options.scheduleDisabled ? "\n            disabled: true," : ""}
          },
        ],
      };
    `,
  );

  return root;
};

type AutomationPreferenceRow = { extension_instance_id: string; automation_id: string; enabled: boolean };

const createDeps = (sourcePath: string, automationPreferences: AutomationPreferenceRow[] = []) => {
  const extensionService = {
    listProjectExtensionInstances: async () => extensionService.listEnabledSourcesForProject(),
    listEnabledSourcesForProject: async () => [
      {
        instance: { id: "instance-1" },
        installedSource: {
          id: "source-1",
          extension_id: "pstdio.lab",
          source_kind: "local_path" as const,
          source_path: sourcePath,
          status: "loaded",
        },
      },
    ],
  };
  const workspaceService = { get: async () => null, getDefault: async () => null };
  const projectService = {
    get: async () => ({ id: "project-1", name: "Project", shorthand: "PS" }),
  };
  const extensionProcessOwners = createTestExtensionProcessOwners(extensionService.listEnabledSourcesForProject);
  processOwners.push(extensionProcessOwners);
  return {
    extensionApiMode: legacyExtensionApi,
    extensionProcessOwners,
    accountService: { watch: () => () => {}, projectSyncStatus: async () => ({ state: "local" }) },
    environmentService: { get: async () => ({ environmentId: "local" }) },
    extensionAutomationPreferencesService: {
      list: async () => automationPreferences,
      get: async (_projectId: string, instanceId: string, automationId: string) =>
        automationPreferences.find(
          (row) => row.extension_instance_id === instanceId && row.automation_id === automationId,
        ) ?? null,
    },
    extensionRuntimeCatalog: createProjectExtensionRuntimeCatalog({
      extensionService: extensionService as never,
      projectService: projectService as never,
      workspaceService: workspaceService as never,
    }),
    extensionService,
    projectService,
    extensionStorageService: {
      ...createTestDocumentStorage(),
      recordId: (type: string, id: string, key: string) => storageRecordId([type, id, "kv"], key),
      getKv: async () => null,
      setKv: async () => {},
      deleteKv: async () => {},
      getCollectionItem: async () => null,
      listCollection: async () => [],
      setCollectionItem: async () => {},
      deleteCollectionItem: async () => {},
    },
    activityEventsService: {},
    fileService: {},
    workspaceService,
    sessionService: {},
  } as never;
};

afterEach(async () => {
  await Promise.all(schedulers.splice(0).map((scheduler) => scheduler.dispose()));
  await Promise.all(processOwners.splice(0).map((owner) => owner.dispose()));

  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("createExtensionScheduler", () => {
  test("shutdown detaches a pending catalog refresh without arming jobs on a late reply", async () => {
    const cron = createTestCronDriver();
    const deps: Parameters<typeof createExtensionScheduler>[0]["deps"] = createDeps(writeScheduledExtension());
    const ready = await deps.extensionRuntimeCatalog.get("project-1");
    const waiting = Promise.withResolvers<typeof ready>();
    const started = Promise.withResolvers<void>();
    let reads = 0;
    deps.extensionRuntimeCatalog.get = () => {
      reads++;
      started.resolve();
      return waiting.promise;
    };
    const scheduler = createExtensionScheduler({
      deps,
      cron: cron.factory,
      listProjectIds: async () => ["project-1", "project-2"],
      watermarkPath: join(createTempRoot(), "watermarks.json"),
    });
    await started.promise;
    const closing = scheduler.dispose();
    try {
      expect(await Promise.race([closing.then(() => "closed"), Bun.sleep(300).then(() => "waiting")])).toBe("closed");
    } finally {
      waiting.resolve(ready);
      await closing;
    }
    await Bun.sleep(0);
    expect(reads).toBe(1);
    expect(cron.size()).toBe(0);
  });

  test("admission and cursor initialization use the single cancellable catalog read", async () => {
    const deps: Parameters<typeof createExtensionScheduler>[0]["deps"] = createDeps(writeScheduledExtension());
    const snapshot = await deps.extensionRuntimeCatalog.get("project-1");
    await assignDeviceAutomation(deps, "project-1", {
      scheduleId: snapshot.runtime.schedules[0]!.id,
      deviceId: "local",
    });
    const cron = createObservedCron();
    let reads = 0;
    deps.extensionRuntimeCatalog.get = async () => {
      reads++;
      return snapshot;
    };
    schedulers.push(
      createExtensionScheduler({
        deps,
        cron: cron.factory,
        listProjectIds: async () => ["project-1"],
        watermarkPath: join(createTempRoot(), "watermarks.json"),
      }),
    );
    await cron.waitForRegistration();
    expect(reads).toBe(1);
  });

  test(
    "runs extension schedule commands with schedule metadata",
    async () => {
      const sourcePath = writeScheduledExtension();
      const run = Promise.withResolvers<void>();
      const state = {
        calls: [] as Array<{ source?: string; metadata?: Record<string, unknown>; params?: unknown }>,
        blocker: run.promise,
      };
      const started = observe(state);

      const now = new Date("2026-05-18T07:56:15.000Z");
      const cron = createObservedCron();
      const scheduler = createExtensionScheduler({
        deps: createDeps(sourcePath),
        listProjectIds: async () => ["project-1"],
        watermarkPath: join(createTempRoot(), "extension-schedule-watermarks.json"),
        now: () => now,
        cron: cron.factory,
      });
      schedulers.push(scheduler);

      await cron.waitForRegistration();
      const fired = cron.fireAll();
      try {
        await Promise.race([started, fired]);
        expect(state.calls).toHaveLength(1);
        expect(scheduler.activity()).toEqual([
          {
            id: expect.any(String),
            label: "Heartbeat",
            description: "Project",
          },
        ]);
      } finally {
        run.resolve();
        await fired;
      }
      expect(state.calls[0]).toMatchObject({
        source: "schedule",
        params: { from: "schedule" },
        metadata: {
          reason: "live",
          runId: expect.any(String),
          scheduleId: "pstdio.lab.schedule.heartbeat",
          scheduleTitle: "Heartbeat",
          scheduledFor: "2026-05-18T07:56:00.000Z",
        },
      });
    },
    scheduleTestTimeout,
  );

  test("skips schedules the user disabled via automation preferences", async () => {
    const sourcePath = writeScheduledExtension();
    const state = { calls: [] as unknown[] };
    observe(state);

    const cron = createTestCronDriver();
    const scheduler = createExtensionScheduler({
      deps: createDeps(sourcePath, [
        { extension_instance_id: "instance-1", automation_id: "pstdio.lab.schedule.heartbeat", enabled: false },
      ]),
      listProjectIds: async () => ["project-1"],
      watermarkPath: join(createTempRoot(), "extension-schedule-watermarks.json"),
      now: () => new Date("2026-05-18T07:56:15.000Z"),
      cron: cron.factory,
    });
    schedulers.push(scheduler);

    await scheduler.refresh();
    expect(cron.size()).toBe(0);
  });

  test(
    "runs author-disabled schedules the user explicitly enabled",
    async () => {
      const sourcePath = writeScheduledExtension({ scheduleDisabled: true });
      const state = { calls: [] as unknown[] };
      observe(state);

      const cron = createObservedCron();
      const scheduler = createExtensionScheduler({
        deps: createDeps(sourcePath, [
          { extension_instance_id: "instance-1", automation_id: "pstdio.lab.schedule.heartbeat", enabled: true },
        ]),
        listProjectIds: async () => ["project-1"],
        watermarkPath: join(createTempRoot(), "extension-schedule-watermarks.json"),
        now: () => new Date("2026-05-18T07:56:15.000Z"),
        cron: cron.factory,
      });
      schedulers.push(scheduler);

      await cron.waitForRegistration();
      await cron.fireAll();
      expect(state.calls).toHaveLength(1);
    },
    scheduleTestTimeout,
  );
});

test(
  "a schedule never runs in the project folder when its explicit workspace is missing",
  async () => {
    const sourcePath = writeScheduledExtension({ workspaceId: "removed-workspace" });
    const state = { calls: [] as unknown[] };
    observe(state);
    const cron = createObservedCron();
    const scheduler = createExtensionScheduler({
      deps: createDeps(sourcePath),
      listProjectIds: async () => ["project-1"],
      watermarkPath: join(createTempRoot(), "watermarks.json"),
      now: () => new Date("2026-05-18T07:56:15.000Z"),
      cron: cron.factory,
    });
    schedulers.push(scheduler);
    await cron.waitForRegistration();
    await cron.fireAll();
    expect(state.calls).toEqual([]);
  },
  scheduleTestTimeout,
);

test("a cloud schedule without a device assignment stays idle", async () => {
  const sourcePath = writeScheduledExtension();
  const deps = {
    ...(createDeps(sourcePath) as unknown as Record<string, unknown>),
    accountService: { watch: () => () => {}, projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) },
  };
  const cron = createTestCronDriver();
  const scheduler = createExtensionScheduler({
    deps: deps as never,
    listProjectIds: async () => ["project-1"],
    watermarkPath: join(createTempRoot(), "watermarks.json"),
    now: () => new Date("2026-05-18T07:56:15.000Z"),
    cron: cron.factory,
  });
  schedulers.push(scheduler);
  await scheduler.refresh();
  expect(cron.size()).toBe(0);
});

test("device-bound maintenance recovers after setup and checks the owner on every tick without account discovery", async () => {
  const deps: Parameters<typeof createExtensionScheduler>[0]["deps"] = createDeps(
    writeScheduledExtension({ deviceRecordKey: "connection" }),
  );
  const projectId = "project-1";
  if (!deps.extensionStorageService) throw new Error("Missing legacy test storage");
  const { records } = await deps.extensionStorageService.open({
    owner: { workbenchId: projectId, extensionId: "pstdio.lab" },
  });
  const recordId = deps.extensionStorageService.recordId("project", projectId, "connection");
  const save = (deviceId: string) =>
    records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ recordId, replace: { deviceId } }],
    });
  deps.accountService.projectSyncStatus = async () => ({ state: "synced", offlineReady: true });
  const state: ScheduleState = { calls: [] };
  observe(state);
  const cron = createTestCronDriver();
  const now = new Date("2026-05-18T07:56:15.000Z");
  const scheduler = createExtensionScheduler({
    deps,
    listProjectIds: async () => [projectId],
    cron: cron.factory,
    now: () => new Date(now),
    watermarkPath: join(createTempRoot(), "watermarks.json"),
  });
  schedulers.push(scheduler);
  await scheduler.refresh();
  const tick = async () => {
    now.setMinutes(now.getMinutes() + 1);
    await cron.fireAll();
  };
  await tick();
  expect(state.calls).toHaveLength(0);
  await save("local");
  await tick();
  expect(state.calls).toHaveLength(1);
  deps.accountService.projectSyncStatus = async () => {
    throw new Error("account unavailable");
  };
  await scheduler.refresh();
  await tick();
  expect(state.calls).toHaveLength(2);
  await save("other-device");
  await tick();
  expect(state.calls).toHaveLength(2);
});

test("publishing webview assets does not rescan schedules across projects", async () => {
  const deps: Parameters<typeof createExtensionScheduler>[0]["deps"] = createDeps(writeScheduledExtension());
  let scans = 0;
  const scheduler = createExtensionScheduler({
    deps,
    listProjectIds: async () => {
      scans++;
      return [];
    },
    watermarkPath: join(createTempRoot(), "watermarks.json"),
  });
  try {
    await scheduler.refresh();
    const before = scans;
    deps.extensionRuntimeCatalog.invalidate({ reason: "webviews_built" });
    expect(scans).toBe(before);
    deps.extensionRuntimeCatalog.invalidate({ reason: "source_changed" });
    expect(scans).toBeGreaterThan(before);
  } finally {
    await scheduler.dispose();
  }
});
