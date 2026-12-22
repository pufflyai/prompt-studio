import { join } from "node:path";
import { projectEvents } from "pst-api-contracts/extension-kernel";

import { closeBackendWorkers, withBackgroundPreparation } from "pst-extensions";
import type { openAppDatabase } from "./app-database";
import type { RouteDeps } from "./features/deps";
import { createArtifactMountWatchService } from "./features/extensions/artifact-mount-watch/watch-service";
import { fireExtensionEvent } from "./features/extensions/extension-event-runtime";
import { createExtensionScheduler } from "./features/extensions/extension-scheduler";
import { createTerminalSupervisor } from "./features/extensions/extension-terminal-runtime";
import type { RuntimeHost } from "./features/runtime/routes";
import { createBrowserSessions } from "./features/runtime/runtime-auth";
import { watchSessionQueueReadiness } from "./features/sessions/session-queue-readiness";
import { prepareQueuedSessionRecovery } from "./features/sessions/session-queue-recovery";
import { createSessionScheduler } from "./features/sessions/session-scheduler";
import { prepareOrphanedSessionRecovery } from "./features/sessions/startup";
import { apiLogger, shutdownLogger } from "./lib/logger";

import type { createProjectService } from "./services/project-service";
import type { createSessionService } from "./services/session-service";
import { runStartupTasks } from "./startup";

const EXTENSION_SCHEDULE_WATERMARK_FILE = "extension-schedule-watermarks.json";
// Leave time to stop backend workers before the outer fatal shutdown deadline.
const WORKER_SHUTDOWN_GRACE_MS = 1_000;

export { closeBeforeFatalExit } from "./fatal-close";

export const createAppTerminalSupervisor = () =>
  createTerminalSupervisor({
    logger: {
      info: (message, metadata) =>
        apiLogger.info({ event: "extension.terminal.log", metadata: metadata ?? {} }, message),
      warn: (message, metadata) =>
        apiLogger.warn({ event: "extension.terminal.log", metadata: metadata ?? {} }, message),
      error: (message, metadata) =>
        apiLogger.error({ event: "extension.terminal.log", metadata: metadata ?? {} }, message),
    },
  });

export const createRuntimeRouteDeps = (input: {
  extensionScheduler: ReturnType<typeof createExtensionScheduler>;
  host: RuntimeHost | undefined;
  sessionService: ReturnType<typeof createSessionService>;
  terminalSupervisor: ReturnType<typeof createTerminalSupervisor>;
}) => {
  if (!input.host) return undefined;

  const activeSessions = async () => {
    const rows = await Promise.all(
      (["queued", "in_progress", "awaiting_input"] as const).map((status) => input.sessionService.listByStatus(status)),
    );
    return rows.flat().map((session) => ({ id: session.id, label: session.title }));
  };

  return {
    host: input.host,
    browserSessions: createBrowserSessions(),
    activity: async () => ({
      sessions: await activeSessions(),
      terminals: await input.terminalSupervisor.activity(),
      jobs: input.extensionScheduler.activity(),
    }),
    cancelActivity: async () => {
      const sessions = await activeSessions();
      // A harness that fails to stop must not keep the runtime up; shutdown closes its worker anyway.
      const cancelled = await Promise.allSettled(
        sessions.map((session) => input.sessionService.cancel(session.id, { shutdownGraceMs: 5_000 })),
      );
      for (const [index, result] of cancelled.entries())
        if (result.status === "rejected")
          shutdownLogger.warn(
            { err: result.reason, event: "runtime.shutdown.session_cancel_failed", session_id: sessions[index]!.id },
            "A session did not stop before shutdown",
          );
      await Promise.all([input.terminalSupervisor.dispose(), input.extensionScheduler.dispose()]);
    },
  };
};

export const startAppExtensionScheduler = (
  deps: RouteDeps,
  projectService: ReturnType<typeof createProjectService>,
  storageRoot: string,
) =>
  createExtensionScheduler({
    deps,
    listProjectIds: async () => (await projectService.list()).map((project) => project.id),
    watermarkPath: join(storageRoot, EXTENSION_SCHEDULE_WATERMARK_FILE),
  });

export const startAppArtifactMountWatch = (deps: RouteDeps, projectService: ReturnType<typeof createProjectService>) =>
  createArtifactMountWatchService({
    deps,
    listProjectIds: async () => (await projectService.list()).map((project) => project.id),
  });

export const startAppDeadRowCleanup = async (
  database: Pick<Awaited<ReturnType<typeof openAppDatabase>>, "path" | "pglite" | "cleanupRetiredRows">,
  isQuiet: () => boolean,
) => {
  if (database.path === ":memory:") return async () => {};
  const { startDeadRowCleanup } = await import("pst-db");
  return startDeadRowCleanup(
    database.pglite,
    database.cleanupRetiredRows,
    (err, table) =>
      apiLogger.warn({ err, table, event: "db.dead_row_cleanup.error" }, "Database cleanup failed; it will retry"),
    isQuiet,
  );
};

const traceShutdownPhase = async <T>(phase: string, close: () => Promise<T>) => {
  const startedAt = performance.now();
  const fields = { event: "runtime.shutdown.phase", phase };
  shutdownLogger.info({ ...fields, state: "started" }, "Runtime shutdown step started");
  try {
    return await close();
  } catch (err) {
    shutdownLogger.error({ ...fields, state: "failed", err }, "Runtime shutdown step failed");
    throw err;
  } finally {
    shutdownLogger.info(
      { ...fields, state: "settled", duration_ms: Math.round(performance.now() - startedAt) },
      "Runtime shutdown step settled",
    );
  }
};

const completedWithinGrace = async (task: Promise<unknown>, graceMs: number) => {
  const deadline = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => deadline.resolve(false), graceMs);
  try {
    return await Promise.race([task.then(() => true), deadline.promise]);
  } finally {
    clearTimeout(timer);
  }
};

// Late harness cleanup can finish after the host closes, so only log its eventual result.
const drainHarnesses = async (close: () => Promise<void>, graceMs: number) => {
  const disposal = close();
  if (await completedWithinGrace(disposal, graceMs)) return;
  const fields = { event: "runtime.shutdown.phase", phase: "harnesses", grace_ms: graceMs };
  shutdownLogger.warn({ ...fields, state: "timed_out" }, "Harness cleanup is still running; stopping backend workers");
  disposal.then(
    () => shutdownLogger.info({ ...fields, state: "late_settled" }, "Harness cleanup finished after its allowance"),
    (err) =>
      shutdownLogger.warn({ ...fields, state: "late_failed", err }, "Harness cleanup failed after its allowance"),
  );
};

const throwShutdownFailures = (failures: Set<unknown>) => {
  const [firstFailure] = failures;
  if (failures.size > 1)
    throw new AggregateError(failures, `Shutdown failed: ${String(firstFailure)}`, { cause: firstFailure });
  if (failures.size === 1) throw firstFailure;
};

export const createAppCloser = (input: {
  closeBackendWorkers: () => Promise<void>;
  harnessShutdownGraceMs?: number;
  startupAbort: AbortController;
  startupDone: Promise<void>;
  getStartupBackgroundDone: () => Promise<void>;
  drainProjectSetups: () => Promise<void>;
  notificationWakeTimer: ReturnType<typeof setInterval>;
  stopDeadRowCleanup: () => Promise<void>;
  unsubscribeExtensionEvents: () => void;
  extensionRuntime: { dispose(): Promise<void>; stopPreparation?: () => Promise<void> };
  extensionScheduler: { dispose(): Promise<void> };
  artifactMountWatch: { dispose(): Promise<void> };
  automationService: { close(): Promise<void> };
  terminalSupervisor: { dispose(): Promise<void> };
  closeDb: () => Promise<void>;
  closeAccount: () => Promise<void>;
  closeSessionHooks: () => Promise<void>;
  stopQueueReadiness: () => Promise<void>;
  sessionQueueLifecycle: RouteDeps["sessionQueueLifecycle"];
  harnessRegistry: RouteDeps["harnessRegistry"];
  extensionProcessOwners: Pick<RouteDeps["extensionProcessOwners"], "dispose">;
  extensionInstallations: RouteDeps["extensionInstallations"];
  nativeDocuments: Pick<RouteDeps["nativeDocuments"], "dispose">;
  textEditing: Pick<RouteDeps["textEditing"], "dispose">;
  skillService?: Pick<RouteDeps["skillService"], "close">;
}) => {
  let closePromise: Promise<void> | null = null;
  return async () => {
    closePromise ??= (async () => {
      // A vacuum holds PGlite's only thread, so database cleanup stops before any other part waits on it.
      const deadRowCleanupStopped = traceShutdownPhase("dead_row_cleanup", () => input.stopDeadRowCleanup());
      deadRowCleanupStopped.catch(() => {});
      const setupsStopped = traceShutdownPhase("project_setup", input.drainProjectSetups);
      setupsStopped.catch(() => {});
      input.startupAbort.abort();
      // Stop admission together. Project activation, hook deliveries and queued launches
      // can all be waiting for a worker that needs to be stopped to release them.
      const consumersStopped = Promise.allSettled([
        traceShutdownPhase("extension_scheduler", () => input.extensionScheduler.dispose()),
        traceShutdownPhase("session_hooks", () => input.closeSessionHooks()),
        traceShutdownPhase("artifact_mounts", () => input.artifactMountWatch.dispose()),
        traceShutdownPhase("session_queue", () => input.sessionQueueLifecycle.close()),
        traceShutdownPhase("queue_readiness", () => input.stopQueueReadiness()),
        traceShutdownPhase("startup", () => input.startupDone).then(() =>
          traceShutdownPhase("startup_background", () => input.getStartupBackgroundDone()),
        ),
      ]);
      // A session hook can wait for a child owned by its extension. Stop those children while hooks drain.
      const processesStopped = traceShutdownPhase("extension_processes", () => input.extensionProcessOwners.dispose());
      const skillsStopped = traceShutdownPhase("skill_catalog", () => input.skillService?.close() ?? Promise.resolve());
      skillsStopped.catch(() => {});
      processesStopped.catch(() => {});
      const installationsStopped = traceShutdownPhase("extension_installations", () =>
        input.extensionInstallations.dispose(),
      );
      installationsStopped.catch(() => {});
      const nativeDocumentsStopped = traceShutdownPhase("text_editing", () => input.textEditing.dispose()).finally(() =>
        traceShutdownPhase("native_documents", () => input.nativeDocuments.dispose()),
      );
      // Some phases are also joined in the finalizer, so record each failure once.
      const failures = new Set<unknown>();
      const recordFailure = (error: unknown) => {
        failures.add(error);
      };
      let harnessesStopped: Promise<void> | undefined;
      let backendsStopped: Promise<void> | undefined;
      let runtimeStopped: Promise<void> | undefined;
      const stopRuntime = () =>
        (runtimeStopped ??= traceShutdownPhase("extension_runtime", () => input.extensionRuntime.dispose()));
      const stopBackendWorkers = () =>
        (backendsStopped ??= (async () => {
          // Harness disposal can call back into a live extension backend.
          await harnessesStopped?.catch(recordFailure);
          await traceShutdownPhase("extension_backends", input.closeBackendWorkers);
        })());
      try {
        const preparationStopped = input.extensionRuntime.stopPreparation?.() ?? Promise.resolve();
        preparationStopped.catch(() => {});
        harnessesStopped = traceShutdownPhase("harnesses", () =>
          drainHarnesses(
            () => input.harnessRegistry.dispose(),
            input.harnessShutdownGraceMs ?? WORKER_SHUTDOWN_GRACE_MS,
          ),
        );
        harnessesStopped.catch(() => {});
        if (!(await completedWithinGrace(consumersStopped, WORKER_SHUTDOWN_GRACE_MS)))
          await stopBackendWorkers().catch(recordFailure);
        await consumersStopped;
        await nativeDocumentsStopped;
        await skillsStopped;
        clearInterval(input.notificationWakeTimer);
        input.unsubscribeExtensionEvents();
        await installationsStopped;
        await stopRuntime();
        await processesStopped;
        // Workers call back into host storage, so they stop before the database closes.
        await stopBackendWorkers();
        // Provisioning hooks may be waiting in a worker. Drain their project writes before closing storage.
        await setupsStopped;
        await traceShutdownPhase("automation", () => input.automationService.close());
        await traceShutdownPhase("terminals", () => input.terminalSupervisor.dispose());
        await preparationStopped;
      } catch (error) {
        recordFailure(error);
      } finally {
        // A part that fails to stop must not leave PGlite open (lessons 0002 and 0014).
        await installationsStopped.catch(recordFailure);
        await nativeDocumentsStopped.catch(recordFailure);
        await skillsStopped.catch(recordFailure);
        await deadRowCleanupStopped.catch(recordFailure);
        await processesStopped.catch(recordFailure);
        await stopRuntime().catch(recordFailure);
        await stopBackendWorkers().catch(recordFailure);
        for (const result of await consumersStopped) {
          if (result.status === "rejected") recordFailure(result.reason);
        }
        await setupsStopped.catch(recordFailure);
        // Final hook/worker writes still need managed-policy authority. Drain account
        // work after those writers, while its startup reads can still use the database.
        await traceShutdownPhase("account", input.closeAccount).catch(recordFailure);
        await traceShutdownPhase("database", () => input.closeDb()).catch(recordFailure);
      }
      throwShutdownFailures(failures);
    })();
    await closePromise;
  };
};

export const closeAppDatabase = async (
  deps: Required<Pick<RouteDeps, "extensionResourceSequencesService" | "extensionStorageService">>,
  closeDb: () => Promise<void>,
) => {
  try {
    await deps.extensionResourceSequencesService.flush();
  } finally {
    try {
      await deps.extensionStorageService.flushStatistics();
    } finally {
      await closeDb();
    }
  }
};

export const startAppLifecycle = async (input: {
  deps: RouteDeps;
  notificationWakeTimer: ReturnType<typeof setInterval>;
  stopDeadRowCleanup?: () => Promise<void>;
  unsubscribeExtensionEvents: () => void;
  extensionRuntime: { dispose(): Promise<void>; stopPreparation?: () => Promise<void> };
  extensionStartup: Promise<void>;
  extensionScheduler: { dispose(): Promise<void> };
  artifactMountWatch: { dispose(): Promise<void> };
  automationService: Pick<RouteDeps["automationService"], "close" | "recoverQueuedRuns">;
  terminalSupervisor: { dispose(): Promise<void> };
  closeDb: () => Promise<void>;
  closeSessionHooks: () => Promise<void>;
  closeAccount?: () => Promise<void>;
}) => {
  const unsubscribeProjectActivation = input.deps.extensionRuntimeCatalog.subscribeActivation((projectId) =>
    fireExtensionEvent(input.deps, projectId, projectEvents.opened, { projectId }),
  );
  const startupAbort = new AbortController();
  // Only sessions present before admission belong to restart recovery. Harness
  // discovery and reattachment can finish later without claiming new requests.
  const [recoverOrphanedSessions, recoverQueuedSessions] = await Promise.all([
    prepareOrphanedSessionRecovery(input.deps),
    prepareQueuedSessionRecovery(input.deps),
  ]);
  const stopQueueReadiness = watchSessionQueueReadiness(input.deps, () =>
    createSessionScheduler(input.deps).drainQueue(),
  );
  const startupBackgroundTasks: Promise<void>[] = [input.extensionStartup];
  const startupDone = withBackgroundPreparation(() =>
    runStartupTasks(input.deps, startupAbort.signal, {
      recoverOrphanedSessions,
      onBackgroundTask: (task) => {
        startupBackgroundTasks.push(
          task.catch((err) => {
            if (!startupAbort.signal.aborted) {
              apiLogger.error({ err, event: "api.startup.background.error" }, "Startup task failed");
            }
          }),
        );
      },
      recoverQueuedAutomation: async () => {
        await input.automationService.recoverQueuedRuns();
      },
      recoverQueuedSessions,
    }),
  ).catch((err) => {
    if (!startupAbort.signal.aborted) apiLogger.error({ err, event: "api.startup.error" }, "Startup task failed");
  });

  const getStartupBackgroundDone = () => Promise.all(startupBackgroundTasks).then(() => undefined);
  // Recovered extension selections need every dependency and the closer that stops them.
  input.deps.extensionInstallations.start();
  const close = createAppCloser({
    ...input,
    stopDeadRowCleanup: input.stopDeadRowCleanup ?? (() => Promise.resolve()),
    drainProjectSetups: input.deps.projectService.stopSetups,
    closeBackendWorkers,
    closeAccount: input.closeAccount ?? (() => input.deps.accountService.close()),
    // Imports stop while their session and file dependencies are still available.
    closeSessionHooks: async () => {
      const stopped = await Promise.allSettled([input.closeSessionHooks(), input.deps.sessionImports.close()]);
      const failures = stopped.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
      if (failures.length) throw new AggregateError(failures, "Could not stop all session services");
    },
    unsubscribeExtensionEvents: () => {
      unsubscribeProjectActivation();
      input.unsubscribeExtensionEvents();
    },
    startupAbort,
    stopQueueReadiness,
    sessionQueueLifecycle: input.deps.sessionQueueLifecycle,
    harnessRegistry: input.deps.harnessRegistry,
    extensionProcessOwners: input.deps.extensionProcessOwners,
    extensionInstallations: input.deps.extensionInstallations,
    nativeDocuments: input.deps.nativeDocuments,
    textEditing: input.deps.textEditing,
    skillService: input.deps.skillService,
    startupDone,
    getStartupBackgroundDone,
  });
  // Startup registers its background tasks before it settles, so this waits for all of them. Their
  // owners log failures; this only says when the runtime has stopped starting up.
  return { close, startupSettled: startupDone.then(getStartupBackgroundDone).catch(() => {}) };
};
