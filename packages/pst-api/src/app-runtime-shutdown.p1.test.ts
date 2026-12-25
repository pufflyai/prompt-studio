import { expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drainLogWrites } from "pst-logging";
import { createAppCloser } from "./app-runtime";
import { createRuntimeRouteDeps } from "./app-runtime-control";
import { createMemoryConnectionSecretStore } from "./features/extensions/connection-secret-store";
import { installExtensionSource } from "./features/extensions/install-extension-source";
import { createTestHarnessRecord, createTestHarnessRegistry } from "./features/harnesses/test-harness-registry";
import type { RuntimeHost } from "./features/runtime/routes";
import { RuntimeAdmission } from "./features/runtime/runtime-admission";
import * as appDatabase from "./open-legacy-app-database";
import * as appAccount from "./services/account/app-account";
import { createTestApp } from "./test-utils/create-test-app";
import { expectRejection } from "./test-utils/expect-rejection";
import { createLegacyTestApp } from "./test-utils/legacy-app";
import { testProjectHome } from "./test-utils/test-project-home";

testProjectHome(
  "app shutdown drains its runtime catalog before closing the database and retires source reads",
  async ({ open }) => {
    const app = await open();
    const catalog = app.deps.extensionRuntimeCatalog;
    const closeCatalog = catalog.close;
    let databaseAvailable = false;
    catalog.close = async () => {
      databaseAvailable = (await app.deps.projectService.list()).length === 0;
      await closeCatalog();
    };
    try {
      await app.close();
      expect(databaseAvailable).toBe(true);
      await expectRejection(catalog.getSourcesRuntime([])).toThrow("closed");
    } finally {
      await app.close();
    }
  },
);

testProjectHome("a failed earlier shutdown phase still retires runtime source authority", async ({ open }) => {
  const app = await open();
  const failure = new Error("Skill shutdown failed");
  const closeSkills = app.deps.skillService.close;
  app.deps.skillService.close = async () => {
    await closeSkills();
    throw failure;
  };
  try {
    await expectRejection(app.close()).toBe(failure);
    await expectRejection(app.deps.extensionRuntimeCatalog.getSourcesRuntime([])).toThrow("closed");
  } finally {
    await app.close().catch(() => {});
  }
});

testProjectHome(
  "app shutdown waits for its skill catalog while the owning database is still available",
  async ({ open }) => {
    const app = await open();
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const closeSkills = app.deps.skillService.close;
    app.deps.skillService.close = async () => {
      entered.resolve();
      await release.promise;
      await closeSkills();
    };
    const closing = app.close();
    try {
      await entered.promise;
      expect(await app.deps.projectService.list()).toEqual([]);
    } finally {
      release.resolve();
      await closing;
    }
  },
);

testProjectHome(
  "a blocked shutdown records its entered phase when ordinary request logs are disabled",
  async ({ open, root }) => {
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
    let app: Awaited<ReturnType<typeof open>> | undefined;
    let closing: Promise<void> | undefined;
    try {
      app = await open({ harnessRegistry: createTestHarnessRegistry([harness]) });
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
    }
  },
);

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
  let schedulerClosed = false;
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
        expect(schedulerClosed).toBe(true);
        if (runtimeFails) throw runtimeFailure;
      },
    },
    extensionScheduler: {
      dispose: async () => {
        schedulerClosed = true;
      },
    },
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

test("earlier app startup failure retires its identity before account and database and preserves cleanup failures", async () => {
  const root = await mkdtemp(join(tmpdir(), "app-history-startup-"));
  const startupFailure = new Error("harness construction failed");
  const accountFailure = new Error("account close failed");
  const databaseFailure = new Error("database close failed");
  const order: string[] = [];
  let watches = 0;
  let stops = 0;
  let physicalAccountClose: (() => Promise<void>) | undefined;
  const originalAccount = appAccount.createAppAccount;
  const accountSpy = spyOn(appAccount, "createAppAccount").mockImplementation((...args) => {
    const actual = originalAccount(...args);
    const watch = actual.accountService.watch;
    const close = actual.accountService.close;
    physicalAccountClose = close;
    actual.accountService.watch = (listener) => {
      watches++;
      const stop = watch(listener);
      return () => {
        stops++;
        order.push("identity");
        stop();
      };
    };
    actual.accountService.close = async () => {
      order.push("account");
      await close();
      throw accountFailure;
    };
    return actual;
  });
  const open = appDatabase.openLegacyAppDatabase;
  const databaseSpy = spyOn(appDatabase, "openLegacyAppDatabase").mockImplementation(async (...args) => {
    const actual = await open(...args);
    return {
      ...actual,
      close: async () => {
        order.push("database");
        await actual.close();
        throw databaseFailure;
      },
    };
  });
  const errors = (error: unknown): unknown[] =>
    error instanceof AggregateError ? error.errors.flatMap(errors) : [error];
  try {
    const result = await createLegacyTestApp(
      {
        config: {
          database: { path: ":memory:" },
          storage: { root },
          sync: { eventBufferSize: 1000 },
          automation: { runsPerMinute: 60 },
          extensions: { buildWebviews: false, release: null },
          transport: { terminalOrigins: [] },
        },
        host: { kind: "standalone" },
      },
      {
        createHarnessRegistry: () => {
          throw startupFailure;
        },
        installExtensionSource,
        connectionSecretStore: createMemoryConnectionSecretStore(),
      },
    ).catch((error: unknown) => error);
    expect(watches).toBe(1);
    expect(stops).toBe(1);
    expect(order).toEqual(["identity", "account", "database"]);
    expect(errors(result)).toEqual([startupFailure, accountFailure, databaseFailure]);
  } finally {
    accountSpy.mockRestore();
    databaseSpy.mockRestore();
    await physicalAccountClose?.().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("app history retirement drains a held identity read before account and database even after history close failure", async () => {
  const order: string[] = [];
  let additions = 0;
  const identityStopped = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const originalAccount = appAccount.createAppAccount;
  const accountSpy = spyOn(appAccount, "createAppAccount").mockImplementation((...args) => {
    const actual = originalAccount(...args);
    const watch = actual.accountService.watch;
    const close = actual.accountService.close;
    actual.accountService.watch = (listener) => {
      const index = additions++;
      const stop = watch(listener);
      return () => {
        if (index === 0) {
          order.push("identity");
          identityStopped.resolve();
        }
        stop();
      };
    };
    actual.accountService.close = async () => {
      order.push("account");
      await close();
    };
    return actual;
  });
  let app: Awaited<ReturnType<typeof createTestApp>> | undefined;
  let closing: Promise<unknown> | undefined;
  let read: Promise<unknown> | undefined;
  const historyFailure = new Error("history retirement failed");
  const databaseFailure = new Error("database flush failed");
  try {
    app = await createTestApp({ connectionSecretStore: createMemoryConnectionSecretStore() });
    const history = app.deps.personalHistoryService;
    expect("close" in history).toBe(true);
    if (!("close" in history) || typeof history.close !== "function") throw new Error("History retirement is missing");
    const retire = history.close;
    history.close = async () => {
      order.push("history");
      await retire();
      throw historyFailure;
    };
    const status = app.deps.accountService.status;
    const statusSpy = spyOn(app.deps.accountService, "status").mockImplementation(async () => {
      entered.resolve();
      await release.promise;
      return status();
    });
    const flushSpy = spyOn(app.deps.extensionResourceSequencesService, "flush").mockImplementation(async () => {
      order.push("database");
      throw databaseFailure;
    });
    read = history.refreshIdentity().catch((error: unknown) => error);
    await entered.promise;
    closing = app.close().catch((error: unknown) => error);
    try {
      await identityStopped.promise;
      expect(order).toEqual(["history", "identity"]);
      release.resolve();
      await read;
      const result = await closing;
      expect(result).toBeInstanceOf(AggregateError);
      expect((result as AggregateError).errors).toEqual([historyFailure, databaseFailure]);
      expect(order).toEqual(["history", "identity", "account", "database"]);
    } finally {
      release.resolve();
      await read;
      await closing;
      statusSpy.mockRestore();
      flushSpy.mockRestore();
    }
  } finally {
    release.resolve();
    await closing;
    await app?.close().catch(() => {});
    accountSpy.mockRestore();
  }
});
