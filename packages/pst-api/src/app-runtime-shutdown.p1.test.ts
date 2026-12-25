import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drainLogWrites } from "pst-logging";
import { createAppCloser } from "./app-runtime";
import { createRuntimeRouteDeps } from "./app-runtime-control";
import { createTestHarnessRecord, createTestHarnessRegistry } from "./features/harnesses/test-harness-registry";
import type { RuntimeHost } from "./features/runtime/routes";
import { RuntimeAdmission } from "./features/runtime/runtime-admission";
import { createTestApp } from "./test-utils/create-test-app";

test("a blocked shutdown records its entered phase when ordinary request logs are disabled", async () => {
  const root = await mkdtemp(join(tmpdir(), "runtime-shutdown-phase-"));
  const previous = { path: process.env.PSTDIO_LOG_PATH, level: process.env.PSTDIO_LOG_LEVEL };
  const path = join(root, "logs.jsonl");
  process.env.PSTDIO_LOG_PATH = path;
  process.env.PSTDIO_LOG_LEVEL = "error";
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const harness = createTestHarnessRecord("worker", {
    provider: {
      dispose: async () => {
        entered.resolve();
        await release.promise;
      },
    },
  });
  let app: Awaited<ReturnType<typeof createTestApp>> | undefined;
  let closing: Promise<void> | undefined;
  try {
    app = await createTestApp({ harnessRegistry: createTestHarnessRegistry([harness]) });
    await (await app.deps.harnessRegistry.get(harness.id))!.capabilities({ projectId: "p1" });
    closing = app.close();
    await entered.promise;
    // A competing writer can leave the harness entry queued after disposal starts.
    await drainLogWrites();
    // Other shutdown phases can append while the file is being read.
    const lines = (await readFile(path, "utf8")).split("\n");
    const entries = lines.slice(0, -1).map((line) => JSON.parse(line));
    expect(entries).toContainEqual(
      expect.objectContaining({
        event: "runtime.shutdown.phase",
        phase: "harnesses",
        state: "started",
      }),
    );
  } finally {
    release.resolve();
    await (closing ?? app?.close());
    if (previous.path === undefined) delete process.env.PSTDIO_LOG_PATH;
    else process.env.PSTDIO_LOG_PATH = previous.path;
    if (previous.level === undefined) delete process.env.PSTDIO_LOG_LEVEL;
    else process.env.PSTDIO_LOG_LEVEL = previous.level;
    await rm(root, { recursive: true, force: true });
  }
});

const harnessShutdownCases: Array<
  [
    string,
    {
      runtimeFails?: boolean;
      stopFails?: boolean;
      dbFails?: boolean;
      projectSetupNeedsProcess?: boolean;
      projectSetupNeedsWorker?: boolean;
      hookNeedsWorker?: boolean;
      harnessOutcome?: "rejected" | "timed_out";
    },
  ]
> = [
  ["the runtime stops cleanly", {}],
  ["project setup waits for its extension-owned subprocess", { projectSetupNeedsProcess: true }],
  ["project setup waits for its backend worker", { projectSetupNeedsWorker: true }],
  ["session, project-open, artifact hooks and queued harness starts need worker shutdown", { hookNeedsWorker: true }],
  ["the runtime fails to stop", { runtimeFails: true }],
  ["runtime, process, and worker cleanup fail", { runtimeFails: true, stopFails: true }],
  ["runtime, process, worker, and database cleanup fail", { runtimeFails: true, stopFails: true, dbFails: true }],
  ["harness cleanup fails", { harnessOutcome: "rejected" }],
  ["harness cleanup misses its deadline", { harnessOutcome: "timed_out" }],
];

test.each(
  harnessShutdownCases,
)("shutdown keeps backend workers available during the harness cleanup allowance when %s", async (_, options) => {
  const { runtimeFails, stopFails, dbFails, harnessOutcome } = options;
  const runtimeFailure = new Error("extension runtime did not stop");
  const processFailure = new Error("process cleanup failed");
  const harnessFailure = new Error("harness cleanup failed");
  const workerFailure = new Error("worker cleanup failed");
  const databaseFailure = new Error("database cleanup failed");
  const harnessEntered = Promise.withResolvers<void>();
  const releaseHarness = Promise.withResolvers<void>();
  const processDisposed = Promise.withResolvers<void>();
  const workerDisposed = Promise.withResolvers<void>();
  const order: string[] = [];
  let drainedHooks = 0;
  const drainHook = async () => {
    if (!options.hookNeedsWorker) return;
    await workerDisposed.promise;
    await Bun.sleep(5);
    drainedHooks++;
  };
  const done = async () => {};
  const close = createAppCloser({
    harnessShutdownGraceMs: harnessOutcome === "timed_out" ? 0 : undefined,
    closeBackendWorkers: async () => {
      order.push("workers");
      workerDisposed.resolve();
      if (stopFails) throw workerFailure;
    },
    startupAbort: new AbortController(),
    startupDone: Promise.resolve(),
    getStartupBackgroundDone: drainHook,
    drainProjectSetups: () => {
      if (options.projectSetupNeedsProcess) return processDisposed.promise;
      if (options.projectSetupNeedsWorker) return workerDisposed.promise;
      return done();
    },
    notificationWakeTimer: setInterval(() => {}, 60_000),
    stopDeadRowCleanup: done,
    unsubscribeExtensionEvents: () => {},
    extensionRuntime: {
      dispose: async () => {
        if (runtimeFails) throw runtimeFailure;
      },
    },
    extensionScheduler: { dispose: done },
    extensionProcessOwners: {
      dispose: async () => {
        order.push("processes");
        processDisposed.resolve();
        if (stopFails) throw processFailure;
      },
    },
    artifactMountWatch: { dispose: drainHook },
    automationService: { close: done },
    terminalSupervisor: { dispose: done },
    closeDb: async () => {
      if (options.hookNeedsWorker) expect(drainedHooks).toBe(5);
      order.push("database");
      if (dbFails) throw databaseFailure;
    },
    closeSessionHooks: drainHook,
    closeAccount: async () => {
      order.push("account");
    },
    stopQueueReadiness: drainHook,
    sessionQueueLifecycle: { close: drainHook } as never,
    harnessRegistry: {
      dispose: async () => {
        harnessEntered.resolve();
        await releaseHarness.promise;
        order.push("harness");
        if (harnessOutcome) throw harnessFailure;
      },
    } as never,
    extensionInstallations: { dispose: done } as never,
    nativeDocuments: { dispose: done },
    textEditing: { dispose: done },
  });
  const closing = close().catch((error) => error);
  try {
    await harnessEntered.promise;
    if (harnessOutcome === "timed_out") {
      // Missing the allowance is not a failure: shutdown stops waiting and exits cleanly.
      expect(await closing).toBeUndefined();
      expect(order).toEqual(["processes", "workers", "account", "database"]);
      releaseHarness.resolve();
      // The late harness failure is logged, not recorded or left unhandled.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(order).toEqual(["processes", "workers", "account", "database", "harness"]);
      return;
    }
    // Give synchronous cleanup and its promise continuations a turn while the harness is held.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(["processes"]);
  } finally {
    releaseHarness.resolve();
    if (options.hookNeedsWorker) {
      try {
        expect(await Promise.race([closing.then(() => "closed"), Bun.sleep(2200).then(() => "stuck")])).toBe("closed");
      } finally {
        workerDisposed.resolve();
      }
    }
    await closing;
  }
  const failure = await closing;
  expect(order).toEqual(["processes", "harness", "workers", "account", "database"]);
  if (stopFails) {
    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure.cause).toBe(runtimeFailure);
    expect(failure.errors).toEqual([
      runtimeFailure,
      processFailure,
      workerFailure,
      ...(dbFails ? [databaseFailure] : []),
    ]);
  } else {
    const failureBeforeHarnesses = runtimeFails ? runtimeFailure : undefined;
    expect(failure).toBe(harnessOutcome === "rejected" ? harnessFailure : failureBeforeHarnesses);
  }
});

test("a forced shutdown still stops terminals and jobs when a session's harness fails to stop", async () => {
  const cancelled: string[] = [];
  let disposed = 0;
  const deps = createRuntimeRouteDeps({
    admission: new RuntimeAdmission(),
    host: {} as RuntimeHost,
    sessionService: {
      listByStatus: async () => {
        throw new Error("Cancellation must use the validated snapshot");
      },
      cancel: async (id: string) => {
        cancelled.push(id);
        if (id === "a") throw new Error("Reply stopped the run");
      },
    } as unknown as Parameters<typeof createRuntimeRouteDeps>[0]["sessionService"],
    terminalSupervisor: { dispose: async () => void disposed++ } as unknown as Parameters<
      typeof createRuntimeRouteDeps
    >[0]["terminalSupervisor"],
    extensionScheduler: { dispose: async () => void disposed++ } as unknown as Parameters<
      typeof createRuntimeRouteDeps
    >[0]["extensionScheduler"],
  });
  await deps!.cancelActivity({
    sessions: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
    terminals: [],
    jobs: [],
  });
  expect(cancelled).toEqual(["a", "b"]);
  expect(disposed).toBe(2);
});

test("the runtime stops admitting sessions and terminals before cancellation starts", async () => {
  const app = await createTestApp({
    host: { kind: "runtime", runtime: { token: "secret", origin: () => null } as RuntimeHost },
  });
  try {
    const runtime = app.deps.runtime!;
    const project = await app.deps.projectService.create({ name: "Shutdown" });
    const create = () => app.deps.sessionService.create({ project_id: project.id, title: "Work", agent: "fake" });
    await create();
    const first = await runtime.admission.shutdown(runtime.activity, false, undefined);
    if (first.state !== "active") throw new Error("Expected active work");
    await create();
    const changed = await runtime.admission.shutdown(runtime.activity, false, first.confirmation);
    if (changed.state !== "active") throw new Error("New session was not shown");
    expect(changed.activity.sessions).toHaveLength(2);
    expect((await runtime.admission.shutdown(runtime.activity, false, changed.confirmation)).state).toBe("accepted");
    await expect(create()).rejects.toThrow("Runtime is shutting down");
    expect(() => app.deps.terminal!.openSession({ cols: 80, rows: 24 })).toThrow("Runtime is shutting down");
  } finally {
    await app.close();
  }
});
