import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { normalizeExtensionSources } from "pst-extensions";
import { createMemoryDocumentStore } from "pst-sync";
import { createDocumentStorage } from "pst-sync/records";
import { createAppRecordsServices } from "../../services/records/service";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { ExtensionsRouteDeps } from "./deps";
import {
  assignDeviceAutomation,
  listDeviceAutomations,
  readDeviceAutomation,
  setDeviceAutomationEnabled,
} from "./device-automations";
import { isAutomationEnabled } from "./extension-automations";
import { createScheduleAdmission } from "./extension-schedule-admission";
import { automationRunId, createAutomationRunJournal } from "./extension-schedule-admission/runs";

const old = "pstdio.pstdio-notes.schedule.tick";
const current = "pstdio.notes.schedule.tick";
const fixture = () => {
  const runtime = normalizeExtensionSources([
    {
      packagePath: "/notes",
      sourcePath: "/notes/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "pstdio.notes",
        publisher: "pstdio",
        name: "notes",
        version: "1.0.0",
        main: "extension.ts",
        enginesPstdio: `^${EXTENSION_API_VERSION}`,
      },
      definition: {
        commands: [{ id: "tick", ref: { kind: "command", id: "tick" }, title: "Tick", run() {} }],
        schedules: [
          {
            id: "tick",
            ref: { kind: "schedule", id: "tick" },
            title: "Tick",
            schedule: "* * * * *",
            command: { kind: "command", id: "tick" },
          },
        ],
      },
    },
  ]);
  const storage = createDocumentStorage({
    owner: { workbenchId: "project", extensionId: "pstdio.automations" },
    store: createMemoryDocumentStore(),
  });
  const preferences = [{ extension_instance_id: "instance", automation_id: old, enabled: true }];
  const deps = {
    extensionStorageService: { open: async () => storage },
    extensionRuntimeCatalog: {
      get: async () => ({
        runtime,
        enabledSources: [{ instance: { id: "instance" }, installedSource: { extension_id: "pstdio.notes" } }],
      }),
    },
    extensionAutomationPreferencesService: {
      list: async () => preferences,
      set: async (input: (typeof preferences)[number]) => {
        const previous = preferences.find((p) => p.automation_id === input.automation_id);
        if (previous) Object.assign(previous, input);
        else preferences.push(input);
        return input;
      },
    },
  } as unknown as ExtensionsRouteDeps;
  return { deps, storage, preferences, schedule: runtime.schedules[0]! };
};

test("toggling a historical schedule preference preserves its identity and disabled state", async () => {
  const f = fixture();
  await setDeviceAutomationEnabled(f.deps, "project", { scheduleId: current, instanceId: "instance", enabled: false });
  expect(f.preferences).toEqual([expect.objectContaining({ automation_id: old, enabled: false })]);
  expect(isAutomationEnabled(f.schedule, "instance", f.preferences)).toBe(false);
});

test.each([old, current])("existing assignment %s keeps its device and actual record key", async (recordId) => {
  const f = fixture();
  await f.storage.records.commit({
    operationId: "seed",
    edits: [
      {
        recordId,
        replace: { scheduleId: recordId, deviceId: "original", enabled: true, startsAt: "2026-11-01T00:00:00Z" },
      },
    ],
  });
  expect(await readDeviceAutomation(f.deps, "project", current)).toMatchObject({
    scheduleId: current,
    deviceId: "original",
  });
  await expectRejection(assignDeviceAutomation(f.deps, "project", { scheduleId: current, deviceId: "other" })).toThrow(
    "assigned",
  );
  await setDeviceAutomationEnabled(f.deps, "project", { scheduleId: old, instanceId: "instance", enabled: false });
  expect((await f.storage.records.list()).map((r) => r.recordId)).toEqual([recordId]);
  expect(await listDeviceAutomations(f.deps, "project")).toEqual([
    expect.objectContaining({ scheduleId: current, deviceId: "original", enabled: false }),
  ]);
});

test("distinct assignment histories cannot silently choose a device", async () => {
  const f = fixture();
  await f.storage.records.commit({
    operationId: "seed",
    edits: [old, current].map((recordId) => ({
      recordId,
      replace: { scheduleId: recordId, deviceId: recordId, enabled: true, startsAt: "2026-11-01T00:00:00Z" },
    })),
  });
  await expectRejection(readDeviceAutomation(f.deps, "project", current)).toThrow(/conflict/i);
  await expectRejection(listDeviceAutomations(f.deps, "project")).toThrow(/conflict/i);
  expect(await f.storage.records.list()).toHaveLength(2);
});

test("historical occurrence claims and cursors cannot execute again after a schedule rename", async () => {
  const f = fixture();
  const scheduledFor = "2026-11-01T00:01:00Z";
  const recordId = automationRunId("project", old, scheduledFor);
  await f.storage.records.commit({
    operationId: "prior-claim",
    edits: [
      {
        recordId,
        replace: { runId: recordId, scheduleId: old, scheduledFor, deviceId: "original", status: "completed" },
      },
      { recordId: JSON.stringify(["cursor", old]), replace: scheduledFor },
    ],
  });
  expect(
    await createAutomationRunJournal(f.deps, "project").claim(
      { scheduleId: current, deviceId: "original", enabled: true, startsAt: "2026-11-01T00:00:00Z" },
      "* * * * *",
      new Date(scheduledFor),
    ),
  ).toBeNull();
  expect(await f.storage.records.list()).toHaveLength(2);
});

test("Records assignments survive restart, serialize competing claims and keep occurrence history local", async () => {
  const home = mkdtempSync(join(tmpdir(), "assignment-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "project", name: "Project" });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  let manager = createAppRecordsServices(input);
  const f = fixture();
  const deps: ExtensionsRouteDeps = {
    ...f.deps,
    extensionApiMode: recordsExtensionApi,
    recordsService: manager.records,
    scheduleCursors: local.schedules,
    environmentService: {
      get: async () => ({ environmentId: "device-a" }),
    } as ExtensionsRouteDeps["environmentService"],
    get extensionStorageService(): never {
      throw new Error("opened legacy storage");
    },
  };
  try {
    const now = new Date("2026-11-01T00:00:00Z");
    const admission = await createScheduleAdmission(deps, "project", await deps.extensionRuntimeCatalog.get("project"));
    const bound = { ...f.schedule, deviceRecordKey: "connection" };
    expect(await admission(bound)).toBeNull();
    const scope = { projectId: "project", ownerId: f.schedule.extensionId };
    await manager.records.registerKinds({ ...scope, kinds: { connection: {} } });
    const owner = manager.records.forOwner(scope);
    const id = JSON.stringify(["project", "project", "kv", "connection"]);
    await owner.commit({ operationId: "bind", edits: [{ id, kind: "connection", replace: { deviceId: "device-a" } }] });
    expect(await admission(bound)).not.toBeNull();
    await owner.commit({ operationId: "move", edits: [{ id, kind: "connection", replace: { deviceId: "device-b" } }] });
    expect(await admission(bound)).toBeNull();
    await owner.commit({
      operationId: "ambiguous",
      edits: [{ id: "connection", kind: "connection", replace: { deviceId: "device-a" } }],
    });
    expect(await admission(bound)).toBeNull();
    const claims = await Promise.allSettled(
      ["device-a", "device-b"].map((deviceId) =>
        assignDeviceAutomation(deps, "project", { scheduleId: current, deviceId }, now),
      ),
    );
    expect(claims.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    const admit = await createScheduleAdmission(deps, "project", await deps.extensionRuntimeCatalog.get("project"));
    const assignment = await admit(f.schedule);
    expect(assignment?.definition?.deviceId).toBe("device-a");
    const journal = createAutomationRunJournal(deps, "project");
    const tick = new Date("2026-11-01T00:01:00Z");
    expect(await journal.claim(assignment!.definition!, "* * * * *", tick)).toBeTruthy();
    await manager.records.close();
    manager = createAppRecordsServices(input);
    deps.recordsService = manager.records;
    expect(
      await createAutomationRunJournal(deps, "project").claim(assignment!.definition!, "* * * * *", tick),
    ).toBeNull();
    await setDeviceAutomationEnabled(deps, "project", { scheduleId: old, instanceId: "instance", enabled: false });
    expect(await listDeviceAutomations(deps, "project")).toEqual([
      expect.objectContaining({ scheduleId: current, deviceId: "device-a", enabled: false }),
    ]);
    expect(await admit(f.schedule)).toBeNull();
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
