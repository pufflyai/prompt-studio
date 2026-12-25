import { afterEach, expect, jest, test } from "bun:test";
import { createAutomationDBService, createDb, createProjectsDBService } from "pst-db";
import {
  createSqliteAutomationTokensAppService,
  createSqliteProjectsAppService,
  openSqliteDatabase,
} from "pst-db/sqlite";
import { normalizeExtensionSources } from "pst-extensions";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { EventBus } from "../sync/event-bus";
import { createAutomationService } from "./automation-service";

let closeDatabase: (() => void | Promise<void>) | undefined;
let projects: ReturnType<typeof createProjectsDBService> | ReturnType<typeof createSqliteProjectsAppService>;
let db: ReturnType<typeof createAutomationDBService> | ReturnType<typeof createSqliteAutomationTokensAppService>;
let service: ReturnType<typeof createAutomationService>;
let projectId: string;
let started: Promise<void>;
let observedAbort: boolean;
let eventBus: EventBus;
let workerAvailable: boolean;
let workerAutomation: boolean;
let executionCount: number;
const extensionId = "example.worker";
const commandId = "example.worker.command.run";

const startService = () => {
  let signalStarted!: () => void;
  started = new Promise<void>((resolve) => {
    signalStarted = resolve;
  });
  observedAbort = false;
  executionCount = 0;
  workerAvailable = true;
  workerAutomation = true;
  eventBus = new EventBus();
  service = createAutomationService({
    experimental: !("getRun" in db),
    automationDBService: db,
    getCommandDeps: () =>
      ({
        extensionRuntimeCatalog: {
          get: async () => ({
            runtime: {
              ...normalizeExtensionSources([]),
              commands: [
                ...(workerAvailable ? [{ id: commandId, extensionId, automation: workerAutomation, params: {} }] : []),
                { id: "peer.command.run", extensionId: "peer", automation: true, params: {} },
                { id: "example.worker.command.private", extensionId, automation: false, params: {} },
              ],
            },
          }),
        },
        eventBus,
        workspaceService: { getDefault: async () => null },
        activityEventsService: { create: async () => {} },
      }) as unknown as ExtensionsRouteDeps,
    executeCommand: async (_deps, input) => {
      executionCount++;
      expect(input.body.source).toBe("automation");
      signalStarted();
      await new Promise<void>((resolve) =>
        input.signal!.addEventListener(
          "abort",
          () => {
            observedAbort = true;
            resolve();
          },
          { once: true },
        ),
      );
      return { outcome: { ok: false, status: "error", reason: "aborted" } } as never;
    },
  });
};

const setup = async (sqlite: boolean) => {
  if (sqlite) {
    const database = openSqliteDatabase({ home: ":memory:", experimental: true });
    closeDatabase = () => database.close();
    db = createSqliteAutomationTokensAppService(database.db);
    projects = createSqliteProjectsAppService(database.db);
  } else {
    const database = await createDb({ path: ":memory:" });
    closeDatabase = () => database.close();
    db = createAutomationDBService(database.db);
    projects = createProjectsDBService(database.db);
  }
  projectId = (await projects.create({ name: "automation" })).id;
  startService();
};

afterEach(async () => {
  try {
    await service?.close();
  } finally {
    await closeDatabase?.();
    closeDatabase = undefined;
  }
});

const enqueue = (key = "run", input = {}) =>
  service.enqueueForExtension({ projectId, extensionId, commandId, input, key });

const testBoth = (name: string, run: () => Promise<void>) => {
  for (const sqlite of [false, true])
    test(sqlite ? `SQLite – ${name}` : name, async () => {
      await setup(sqlite);
      await run();
    });
};

testBoth("reuses extension principals and runs without machine tokens", async () => {
  const owners = await Promise.all([1, 2].map(() => db.getExtensionPrincipal({ projectId, extensionId })));
  expect(owners[0].id).toBe(owners[1].id);
  const run = await enqueue();
  expect((await service.getForExtension({ projectId, extensionId }, run.id))?.id).toBe(run.id);
  if ("getRun" in db) {
    const stored = await db.getRun(projectId, run.id);
    expect(stored?.principal_id).toBe(owners[0].id);
    expect(stored?.token_id).toBeNull();
  }
  await started;
});

testBoth("reuses an idempotency key and rejects changed input", async () => {
  const first = await enqueue();
  expect((await enqueue()).id).toBe(first.id);
  await expectRejection(enqueue("run", { metadata: { different: true } })).toMatchObject({
    code: "idempotency_conflict",
  });
  await started;
});

testBoth("scopes reads and cancellation to the extension and project", async () => {
  const run = await enqueue();
  await started;
  expect((await service.listForExtension({ projectId, extensionId })).map((entry) => entry.id)).toEqual([run.id]);
  expect(await service.listForExtension({ projectId, extensionId: "peer" })).toEqual([]);
  expect(await service.getForExtension({ projectId, extensionId: "peer" }, run.id)).toBeUndefined();
  await expectRejection(service.cancelForExtension({ projectId, extensionId: "peer" }, run.id)).toMatchObject({
    status: 404,
  });
  const otherProject = (await projects.create({ name: "other" })).id;
  expect(await service.getForExtension({ projectId: otherProject, extensionId }, run.id)).toBeUndefined();
  expect(await service.listForExtension({ projectId, extensionId }, { status: ["failed"] })).toEqual([]);
  const cancelled = await service.cancelForExtension({ projectId, extensionId }, run.id);
  expect(observedAbort).toBe(true);
  expect(cancelled.status).toBe("cancelled");
});

testBoth("rejects another extension's command and commands without automation enabled", async () => {
  for (const target of ["peer.command.run", "example.worker.command.private"]) {
    await expectRejection(
      service.enqueueForExtension({ projectId, extensionId, commandId: target, input: {}, key: "denied" }),
    ).toMatchObject({ status: 403 });
  }
});

testBoth("validates the same strict input and key limits as machine runs", async () => {
  await expectRejection(enqueue("")).toMatchObject({ code: "invalid_idempotency_key" });
  await expectRejection(enqueue("x".repeat(201))).toMatchObject({ code: "invalid_idempotency_key" });
  await expectRejection(enqueue("extra", { projectId: "foreign" })).toMatchObject({ code: "invalid_automation_input" });
  await expectRejection(enqueue("large", { metadata: { text: "x".repeat(65536) } })).toMatchObject({
    code: "invalid_automation_input",
  });
});

testBoth("delivers extension status events to view refresh subscribers", async () => {
  const run = await enqueue();
  await started;
  await service.cancelForExtension({ projectId, extensionId }, run.id);
  await Bun.sleep(0);
  const events = eventBus.getSince(0).filter((event) => event.table === "extension_events");
  expect(events).toHaveLength(3);
  for (const event of events) {
    expect(event.data).toMatchObject({ projectId, eventId: `${extensionId}.event.automation-run-changed` });
  }
});

test("recovers interrupted extension runs as retryable failures and publishes the change", async () => {
  await setup(false);
  if (!("createRun" in db)) throw new Error("Expected durable automation storage");
  const principal = await db.getExtensionPrincipal({ projectId, extensionId });
  const stored = await db.createRun({
    projectId,
    principalId: principal.id,
    tokenId: null,
    commandId,
    idempotencyKey: "interrupted",
    inputHash: "hash",
    inputJson: { commandId, input: {} },
  });
  await db.claimQueuedRun(stored.run.id);
  await service.recoverInterruptedRuns();
  const recovered = await service.getForExtension({ projectId, extensionId }, stored.run.id);
  expect(recovered).toMatchObject({ status: "failed", error: { code: "host_restarted", retryable: true } });
  await Bun.sleep(0);
  expect(eventBus.getSince(0)).toHaveLength(1);
});

testBoth("cancelling a terminal run does not emit another status transition", async () => {
  const run = await enqueue();
  await started;
  await service.cancelForExtension({ projectId, extensionId }, run.id);
  await Bun.sleep(0);
  const cursor = eventBus.seq;
  await service.cancelForExtension({ projectId, extensionId }, run.id);
  await Bun.sleep(0);
  expect(eventBus.getSince(cursor)).toEqual([]);
});

for (const change of ["removed", "disabled"]) {
  testBoth(`returns an existing run after its worker is ${change}`, async () => {
    const first = await enqueue();
    await started;
    await service.cancelForExtension({ projectId, extensionId }, first.id);
    if (change === "removed") workerAvailable = false;
    else workerAutomation = false;
    expect((await enqueue()).id).toBe(first.id);
    await expectRejection(enqueue("run", { metadata: { changed: true } })).toMatchObject({
      code: "idempotency_conflict",
    });
    await expectRejection(enqueue("new")).toMatchObject({ code: "automation_scope_denied" });
  });
}

testBoth("a cancelled delayed extension run never claims or executes its command", async () => {
  jest.useFakeTimers();
  try {
    const notBefore = new Date(Date.now() + 100).toISOString();
    const run = await service.enqueueForExtension({
      projectId,
      extensionId,
      commandId,
      input: {},
      key: "delayed",
      notBefore,
    });
    if ("getRun" in db) expect((await db.getRun(projectId, run.id))?.input_json).toMatchObject({ notBefore });
    expect((await service.getForExtension({ projectId, extensionId }, run.id))?.status).toBe("queued");
    expect(executionCount).toBe(0);
    expect((await service.cancelForExtension({ projectId, extensionId }, run.id)).status).toBe("cancelled");
    jest.advanceTimersByTime(120);
    expect((await service.getForExtension({ projectId, extensionId }, run.id))?.status).toBe("cancelled");
    expect(executionCount).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
testBoth("the delayed deadline participates in admission validation and idempotency", async () => {
  await expectRejection(
    service.enqueueForExtension({
      projectId,
      extensionId,
      commandId,
      input: {},
      key: "invalid-date",
      notBefore: "tomorrow",
    }),
  ).toMatchObject({ code: "invalid_automation_input" });
  const notBefore = new Date(Date.now() + 60_000).toISOString();
  const input = { projectId, extensionId, commandId, input: {}, key: "same-time", notBefore };
  const run = await service.enqueueForExtension(input);
  expect((await service.enqueueForExtension(input)).id).toBe(run.id);
  await expectRejection(
    service.enqueueForExtension({ ...input, notBefore: new Date(Date.parse(notBefore) + 1).toISOString() }),
  ).toMatchObject({ code: "idempotency_conflict" });
  expect(executionCount).toBe(0);
});

test("SQLite drops running and delayed extension runs on restart and keeps the retry identity", async () => {
  await setup(true);
  const owner = { projectId, extensionId };
  const active = await enqueue();
  await started;
  const delayed = await service.enqueueForExtension({
    ...owner,
    commandId,
    input: {},
    key: "delayed",
    notBefore: new Date(Date.now() + 60_000).toISOString(),
  });
  expect(delayed.status).toBe("queued");
  await service.close();
  expect(observedAbort).toBe(true);
  expect(executionCount).toBe(1);

  startService();
  expect(await service.recoverInterruptedRuns()).toBe(0);
  expect(await service.recoverQueuedRuns()).toBe(0);
  expect(await service.listForExtension(owner)).toEqual([]);
  for (const run of [active, delayed]) {
    expect(await service.getForExtension(owner, run.id)).toBeUndefined();
    await expectRejection(service.cancelForExtension(owner, run.id)).toMatchObject({
      status: 404,
      code: "run_unknown",
    });
  }
  expect(executionCount).toBe(0);
  expect((await enqueue()).id).toBe(active.id);
  await started;
  await service.cancelForExtension(owner, active.id);
  expect(executionCount).toBe(1);
});
