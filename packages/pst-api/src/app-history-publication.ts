import { hostname } from "node:os";
import { setImmediate } from "node:timers/promises";
import type { ApprovalRequest } from "pst-api-contracts";
import { createHistoryPublicationCoordinator } from "./services/core-records/history/publication-coordinator";
import { historyReferenceWriter } from "./services/core-records/history/references";
import type { createPersonalIdentity } from "./services/personal-history/identity";
import { type createProjectWork, ProjectRemovalInProgress } from "./services/project-work";
import type { createSqliteAppRecordsState } from "./sqlite-app-records-state";

interface HistoryPublicationInput {
  state: Pick<ReturnType<typeof createSqliteAppRecordsState>, "local" | "manager" | "app" | "privateOwner">;
  identity: ReturnType<typeof createPersonalIdentity>;
  projectWork: ReturnType<typeof createProjectWork>;
  deviceId: string;
  approvals?: {
    current(id: string): ApprovalRequest[];
    watch(changed: (id: string) => void): () => void;
  };
  onError: (error: unknown) => void;
}
const combined = (failures: unknown[]) =>
  failures.length === 1 ? failures[0] : new AggregateError(failures, "App history publication failed");

const projectAvailable = (input: HistoryPublicationInput, id: string) =>
  !input.projectWork.blocked(id) && !input.projectWork.hidden(id) && !!input.state.local.projects.get(id);
const reconcileProject = async (
  input: HistoryPublicationInput,
  id: string,
  signal: AbortSignal,
  report: (error: unknown, failures: unknown[]) => void,
) => {
  const failures: unknown[] = [];
  if (!projectAvailable(input, id)) return { failures, incomplete: false };
  let admitted: AbortSignal | undefined;
  const revision = input.identity.revision;
  try {
    await input.projectWork.run(
      id,
      async (active) => {
        admitted = active;
        active.throwIfAborted();
        if (!projectAvailable(input, id)) return;
        await input.state.manager.core.history.reconcile(id, undefined, { signal: active });
        active.throwIfAborted();
      },
      signal,
      { cancelOnFreeze: true },
    );
  } catch (error) {
    const gateCancelled = !admitted && error instanceof ProjectRemovalInProgress;
    if (!gateCancelled && !(admitted?.aborted && error === admitted.reason)) report(error, failures);
  }
  return { failures, incomplete: failures.length > 0 || revision !== input.identity.revision };
};

const reconcileProjects = async (
  input: HistoryPublicationInput,
  signal: AbortSignal,
  report: (error: unknown, failures: unknown[]) => void,
) => {
  const failures: unknown[] = [];
  let incomplete = false;
  let after: string | undefined;
  try {
    while (true) {
      signal.throwIfAborted();
      const page = input.state.local.projects.page(after, 200);
      if (!page.length) break;
      for (const project of page) {
        signal.throwIfAborted();
        const result = await reconcileProject(input, project.id, signal, report);
        failures.push(...result.failures);
        incomplete ||= result.incomplete;
      }
      after = page.at(-1)!.id;
      await setImmediate();
    }
  } catch (error) {
    if (signal.aborted && error === signal.reason && !failures.length) throw error;
    report(error, failures);
    incomplete = true;
  }
  return { failures, incomplete };
};

const retirePublication = async (input: {
  stops: Array<() => void>;
  running?: Promise<void>;
  child: ReturnType<typeof createHistoryPublicationCoordinator>;
  firstFailure: () => { error: unknown } | undefined;
  cancelled: (error: unknown) => boolean;
  report: (error: unknown, failures: unknown[]) => void;
}) => {
  const failures: unknown[] = [];
  for (const stop of input.stops.splice(0)) {
    try {
      stop();
    } catch (error) {
      input.report(error, failures);
    }
  }
  for (const finish of [() => input.running, () => input.child.close()]) {
    try {
      await finish();
    } catch (error) {
      const previous = input.firstFailure();
      if (!input.cancelled(error) && (!previous || error !== previous.error)) failures.push(error);
    }
  }
  const previous = input.firstFailure();
  if (previous) failures.unshift(previous.error);
  if (failures.length) throw combined(failures);
};

/** Local app work, independent of relay workbenches; borrowed state/identity stay open through close. */
export const createAppHistoryPublication = (input: HistoryPublicationInput) => {
  const controller = new AbortController();
  const signal = controller.signal;
  const closedReason = new Error("App history publication closed");
  const child = createHistoryPublicationCoordinator({
    records: input.state.manager.records,
    local: input.state.local,
    projectWork: input.projectWork,
    privateOwner: input.state.privateOwner,
    deviceId: input.deviceId,
    pendingApprovals: input.approvals?.current,
    publishReference: historyReferenceWriter(input.state.manager.records, input.deviceId, hostname() || input.deviceId),
    signal,
    subscribeLocalMutations: input.state.app.observeHistoryChanges,
    onError: input.onError,
  });
  let reconcilePending = true;
  let publicationDirty = true;
  let acceptedVersion = input.identity.version;
  let started = false;
  let closing = false;
  let running: Promise<void> | undefined;
  let closeJob: Promise<void> | undefined;
  let firstFailure: { error: unknown } | undefined;
  const stops: Array<() => void> = [];
  const cancelled = (error: unknown) => signal.aborted && error === signal.reason;
  const report = (error: unknown, failures: unknown[]) => {
    if (cancelled(error)) return;
    failures.push(error);
    try {
      input.onError(error);
    } catch (observer) {
      failures.push(observer);
    }
  };
  const reconcile = async (failures: unknown[]) => {
    publicationDirty = true;
    try {
      await input.state.privateOwner();
      signal.throwIfAborted();
      acceptedVersion = input.identity.version;
      reconcilePending = false;
      const result = await reconcileProjects(input, signal, report);
      reconcilePending ||= result.incomplete;
      failures.push(...result.failures);
    } catch (error) {
      reconcilePending = true;
      if (cancelled(error)) throw error;
      report(error, failures);
    }
  };
  const publish = async (failures: unknown[]) => {
    publicationDirty = false;
    const revision = input.identity.revision;
    try {
      await child.drain();
    } catch (error) {
      publicationDirty = true;
      if (!cancelled(error)) failures.push(error);
    } finally {
      publicationDirty ||= revision !== input.identity.revision;
    }
  };
  const pass = async () => {
    const failures: unknown[] = [];
    try {
      signal.throwIfAborted();
      if (reconcilePending) await reconcile(failures);
      signal.throwIfAborted();
      if (publicationDirty) await publish(failures);
    } catch (error) {
      if (!cancelled(error)) report(error, failures);
      else if (!failures.length) throw error;
    }
    if (failures.length) throw combined(failures);
    signal.throwIfAborted();
  };
  const loop = async () => {
    do {
      await pass();
    } while (reconcilePending || publicationDirty);
  };
  const run = () => {
    if (closing) return Promise.reject(closedReason);
    if (running) return running;
    const operation = Promise.resolve().then(loop);
    running = operation;
    void operation.then(
      () => {
        if (running === operation) running = undefined;
        if (!closing && (reconcilePending || publicationDirty)) void run();
      },
      (error: unknown) => {
        if (!cancelled(error) && !firstFailure) firstFailure = { error };
        if (running === operation) running = undefined;
      },
    );
    return operation;
  };
  const wake = () => {
    if (closing) return;
    publicationDirty = true;
    if (started) void run();
  };
  const drain = async () => {
    if (!started) throw new Error("App history publication is not started");
    if (closing) throw closedReason;
    publicationDirty = true;
    do {
      await run();
    } while (running || reconcilePending || publicationDirty);
  };
  const close = () => {
    if (closeJob) return closeJob;
    closing = true;
    closeJob = Promise.resolve().then(() =>
      retirePublication({ stops, running, child, firstFailure: () => firstFailure, cancelled, report }),
    );
    controller.abort(closedReason);
    return closeJob;
  };
  return {
    wake,
    drain,
    close,
    start() {
      if (closing) return Promise.reject(closedReason);
      if (!started) {
        started = true;
        try {
          stops.push(input.state.app.observeHistoryChanges(wake));
          if (input.approvals)
            stops.push(
              input.approvals.watch((id) => {
                if (closing) return;
                try {
                  if (input.state.local.history.requestSessionPublication(id)) wake();
                } catch (error) {
                  input.onError(error);
                }
              }),
            );
          stops.push(
            input.identity.watch(() => {
              if (closing || acceptedVersion === input.identity.version) return;
              acceptedVersion = input.identity.version;
              reconcilePending = true;
              wake();
            }),
          );
        } catch (error) {
          const failures: unknown[] = [];
          report(error, failures);
          firstFailure ??= { error: combined(failures) };
          return close();
        }
      }
      return drain();
    },
  };
};
