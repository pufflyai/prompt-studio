import type { CreateAutomationRunInput } from "pst-api-contracts";
import { isExperimentalSqliteEnabled } from "pst-db/provider";
import { canonicalRuntimeId } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import { executeProjectExtensionCommand } from "../extensions/execute-project-extension-command";
import { SessionCancellationCleanupError } from "../sessions/session-request-cancellation";
import { createAutomationRunExecutor } from "./automation-execution";
import {
  type AutomationPolicyDeps,
  AutomationRequestError,
  DEFAULT_RUNS_PER_MINUTE,
  DEFAULT_SHUTDOWN_GRACE_MS,
  recordRunActivity,
  toRunRecord,
} from "./automation-policy";
import type { AutomationOwnerStorage, AutomationStorage } from "./automation-run-store";
import { createDelayedExecution } from "./delayed-execution";
import { createExtensionAutomationService } from "./extension-automation-service";
import { createMemoryAutomationRuns } from "./memory-automation-runs";

type AutomationServiceDeps = Omit<AutomationPolicyDeps, "automationDBService"> & {
  automationDBService: AutomationStorage | AutomationOwnerStorage;
  maxRunsPerMinute?: number;
  executeCommand?: typeof executeProjectExtensionCommand;
  shutdownGraceMs?: number;
};

const canonicalRun = async (deps: AutomationServiceDeps, row: Parameters<typeof toRunRecord>[0]) => {
  const record = toRunRecord(row);
  const { runtime } = await deps.getCommandDeps().extensionRuntimeCatalog.get(row.project_id);
  return { ...record, commandId: canonicalRuntimeId(runtime, row.command_id) };
};

const recoverQueuedRuns = async (
  db: AutomationPolicyDeps["automationDBService"],
  start: (runId: string, notBefore?: string) => void,
) => {
  const queued = await db.listQueuedRuns();
  for (const run of queued) start(run.id, (run.input_json as CreateAutomationRunInput | undefined)?.notBefore);
  return queued.length;
};

const waitForExecutions = async (executions: Promise<void>[], shutdownGraceMs: number) => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.allSettled(executions).then(() => true),
      new Promise<false>((resolve) => {
        timeout = setTimeout(() => resolve(false), shutdownGraceMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
};

const hasRunStorage = (storage: AutomationStorage | AutomationOwnerStorage): storage is AutomationStorage =>
  "createRun" in storage && typeof storage.createRun === "function";

export const createAutomationService = (input: AutomationServiceDeps) => {
  const experimental = input.experimental ?? isExperimentalSqliteEnabled();
  const storage = experimental
    ? { ...input.automationDBService, ...createMemoryAutomationRuns({ assertOpen: () => assertOpen() }) }
    : input.automationDBService;
  if (!hasRunStorage(storage)) throw new Error("The legacy runtime requires durable automation run storage");
  const deps = { ...input, experimental, automationDBService: storage };
  let closing = false;
  const assertOpen = () => {
    if (closing) throw new AutomationRequestError("automation_host_stopping", "The automation host is stopping.", 409);
  };
  const delayed = createDelayedExecution((runId) => executeNow(runId));
  const activeRuns = new Map<
    string,
    { controller: AbortController; execution: Promise<void>; cleanupFailed: boolean }
  >();
  const admissionLocks = new Map<string, Promise<void>>();
  const maxRunsPerMinute = deps.maxRunsPerMinute ?? DEFAULT_RUNS_PER_MINUTE;
  const executeCommand = deps.executeCommand ?? executeProjectExtensionCommand;
  const shutdownGraceMs = deps.shutdownGraceMs ?? DEFAULT_SHUTDOWN_GRACE_MS;
  const runExecutor = createAutomationRunExecutor({ ...deps, executeCommand });
  const withAdmissionLock = async <T>(key: string, task: () => Promise<T>) => {
    const previous = admissionLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    admissionLocks.set(key, current);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (admissionLocks.get(key) === current) admissionLocks.delete(key);
    }
  };

  const executeNow = (runId: string) => {
    if (activeRuns.has(runId)) return;
    const controller = new AbortController();
    const active = { controller, execution: Promise.resolve(), cleanupFailed: false };
    const execution = Promise.resolve()
      .then(() => runExecutor.executeRun(runId, controller.signal))
      .catch((error) => {
        if (error instanceof SessionCancellationCleanupError) active.cleanupFailed = true;
        apiLogger.error(
          { err: error, event: "automation.execution.failed", run_id: runId },
          "Detached automation execution failed",
        );
      })
      .finally(() => {
        if (!active.cleanupFailed && activeRuns.get(runId)?.execution === execution) activeRuns.delete(runId);
      });
    active.execution = execution;
    activeRuns.set(runId, active);
  };

  const startExecution = delayed.start;

  const stopExecution = async (runId: string) => {
    delayed.cancel(runId);
    const active = activeRuns.get(runId);
    if (active) {
      active.controller.abort(new DOMException("Automation run cancelled.", "AbortError"));
      if (!(await waitForExecutions([active.execution], shutdownGraceMs))) {
        throw new AutomationRequestError("automation_cancellation_pending", "Automation run is still stopping.", 409);
      }
      if (active.cleanupFailed) {
        throw new AutomationRequestError(
          "automation_cancellation_pending",
          "Automation run cancellation cleanup is not confirmed.",
          409,
        );
      }
    }
    return runExecutor.cancelStoredRun(runId);
  };

  const cancelOwnedRun = async (runId: string) => {
    const settled = await stopExecution(runId);
    if (!settled)
      throw new AutomationRequestError(
        experimental ? "run_unknown" : "automation_run_not_found",
        "Automation run not found.",
        404,
      );
    return canonicalRun(deps, settled);
  };

  const close = async () => {
    closing = true;
    delayed.close();
    if (experimental)
      for (const run of await deps.automationDBService.listQueuedRuns()) await runExecutor.cancelStoredRun(run.id);
    const active = [...activeRuns.values()];
    if (active.length === 0) return;
    for (const run of active) run.controller.abort(new DOMException("Prompt Studio is shutting down.", "AbortError"));
    await waitForExecutions(
      active.map((run) => run.execution),
      shutdownGraceMs,
    );
    if (experimental) for (const [runId] of activeRuns) await runExecutor.cancelStoredRun(runId);
  };

  return {
    ...createExtensionAutomationService({
      deps,
      withAdmissionLock,
      maxRunsPerMinute,
      startExecution,
      cancelOwnedRun,
      assertOpen,
    }),
    async cancelProjectRuns(projectId: string) {
      for (const run of await deps.automationDBService.listActiveProjectRuns(projectId)) await stopExecution(run.id);
    },
    close,
    recoverInterruptedRuns: () =>
      experimental
        ? Promise.resolve(0)
        : deps.automationDBService.recoverInterruptedRuns((run) => recordRunActivity(deps, run)),
    recoverQueuedRuns: () =>
      experimental ? Promise.resolve(0) : recoverQueuedRuns(deps.automationDBService, startExecution),
  };
};
