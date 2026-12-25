import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate } from "node:timers/promises";
import type { createSqliteCoreServices, HistoryChange } from "pst-db/sqlite";
import { type createProjectWork, ProjectRemovalInProgress } from "../../project-work";
import type { RecordsService } from "../../records/types";
import type { PrivateRecordOwner } from "../preferences-store";
import { createHistoryPublicationJournal } from "./publication-journal";
import { createHistoryPublisher, type HistoryPublisherInput } from "./publisher";

interface PublicationResult {
  committed: number;
  acknowledged: number;
  skipped: number;
}
interface PublicationInput {
  records: RecordsService;
  local: Pick<ReturnType<typeof createSqliteCoreServices>, "history" | "projects">;
  projectWork: ReturnType<typeof createProjectWork>;
  privateOwner: () => Promise<PrivateRecordOwner | undefined>;
  deviceId: string;
  pendingApprovals?: HistoryPublisherInput["pendingApprovals"];
  publishReference?: HistoryPublisherInput["publishReference"];
  signal?: AbortSignal;
  /** Actual local mutation completion hints; remote announcements must not enter this adapter. */
  subscribeLocalMutations: (wake: () => void) => () => void;
  /** Synchronous host observer. Throwing does not replace the original source/cleanup failure. */
  onError: (error: unknown) => void;
}
const emptyResult = (): PublicationResult => ({ committed: 0, acknowledged: 0, skipped: 0 });
const addResult = (total: PublicationResult, next: PublicationResult) => {
  total.committed += next.committed;
  total.acknowledged += next.acknowledged;
  total.skipped += next.skipped;
};
const combined = (failures: unknown[]) =>
  failures.length === 1 ? failures[0] : new AggregateError(failures, "History publication failed");

const publishSource = async (input: PublicationInput, source: HistoryChange, signal: AbortSignal) => {
  const result = emptyResult();
  const failures: unknown[] = [];
  let admittedSignal: AbortSignal | undefined;
  const failed = (error: unknown) => {
    // Without a callback, this rejection belongs to the trusted run gate; no source code ran.
    const admissionCancelled = !admittedSignal && error instanceof ProjectRemovalInProgress;
    if (admissionCancelled || (admittedSignal?.aborted && error === admittedSignal.reason)) result.skipped++;
    else failures.push(error);
  };
  const projectId = source.projectId;
  const available = () =>
    projectId &&
    !input.projectWork.blocked(projectId) &&
    !input.projectWork.hidden(projectId) &&
    !!input.local.projects.get(projectId);
  if (!projectId || !available()) return { result: { ...result, skipped: 1 }, failures };
  try {
    await input.projectWork.run(
      projectId,
      async (admitted) => {
        admittedSignal = admitted;
        admitted.throwIfAborted();
        if (!available()) {
          result.skipped++;
          return;
        }
        const journal = input.local.history;
        let current = journal.change(source.kind, source.id);
        if (!current || current.projectId !== projectId) return;
        let claim = journal.owner(source.kind, source.id);
        const adoption = claim ? undefined : await input.privateOwner();
        admitted.throwIfAborted();
        current = journal.change(source.kind, source.id);
        claim = journal.owner(source.kind, source.id);
        const owner = claim?.owner ?? adoption?.owner;
        if (!available() || !current || current.projectId !== projectId || !owner) {
          result.skipped++;
          return;
        }
        const view = createHistoryPublicationJournal({ journal, source: current, owner, adoption, signal: admitted });
        const publisher = createHistoryPublisher({
          records: input.records,
          journal: view,
          deviceId: input.deviceId,
          publishReference: input.publishReference,
          pendingApprovals: input.pendingApprovals,
          owner,
          signal: admitted,
        });
        try {
          addResult(result, await publisher.drain());
        } catch (error) {
          failed(error);
        } finally {
          try {
            await publisher.close();
          } catch (error) {
            failed(error);
          }
        }
      },
      signal,
      { cancelOnFreeze: true },
    );
  } catch (error) {
    failed(error);
  }
  return { result, failures };
};

/** App-owned local publication; construction is inert until start, wake or an explicit drain. */
export const createHistoryPublicationCoordinator = (input: PublicationInput) => {
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal;
  const closedReason = new Error("History publication coordinator closed");
  let closing = false;
  let dirty = false;
  let stop: (() => void) | undefined;
  let running: Promise<PublicationResult> | undefined;
  let closeJob: Promise<void> | undefined;
  let firstFailure: { error: unknown } | undefined;
  const cancelled = (error: unknown) => signal.aborted && error === signal.reason;
  const observe = (error: unknown, failures: unknown[]) => {
    if (cancelled(error)) return;
    failures.push(error);
    try {
      input.onError(error);
    } catch (observer) {
      failures.push(observer);
    }
  };
  const pass = async () => {
    const total = emptyResult();
    const failures: unknown[] = [];
    let after: Pick<HistoryChange, "kind" | "id"> | undefined;
    try {
      while (true) {
        signal.throwIfAborted();
        const page = input.local.history.pending(200, after);
        if (!page.length) break;
        for (const source of page) {
          signal.throwIfAborted();
          const attempt = await publishSource(input, source, signal);
          addResult(total, attempt.result);
          for (const error of attempt.failures) observe(error, failures);
        }
        // The global metadata keyset advances even when a source changed, failed or stayed unpublishable.
        after = page.at(-1);
        await setImmediate();
      }
    } catch (error) {
      if (cancelled(error) && !failures.length) throw error;
      observe(error, failures);
    }
    if (failures.length) throw combined(failures);
    return total;
  };
  const pump = async () => {
    const total = emptyResult();
    do {
      dirty = false;
      addResult(total, await pass());
    } while (dirty);
    return total;
  };
  // A mutation only wakes the host. A cancelled command must not lend
  // its project lease to publication of an already committed write.
  const publish = AsyncLocalStorage.bind(pump);
  const drain = () => {
    if (closing) return Promise.reject(closedReason);
    dirty = true;
    if (running) return running;
    const operation = Promise.resolve().then(publish);
    running = operation;
    // Install both settlement paths before exposing a background wake or its awaitable result.
    void operation.then(
      () => {
        if (running === operation) running = undefined;
      },
      (error: unknown) => {
        if (!cancelled(error) && !firstFailure) firstFailure = { error };
        if (running === operation) running = undefined;
      },
    );
    return operation;
  };
  const wake = () => {
    if (!closing) void drain();
  };
  return {
    wake,
    drain,
    start() {
      if (closing) throw closedReason;
      if (!stop) {
        stop = input.subscribeLocalMutations(wake);
        wake();
      }
    },
    close() {
      if (closeJob) return closeJob;
      closing = true;
      closeJob = Promise.resolve().then(async () => {
        const failures: unknown[] = [];
        try {
          stop?.();
        } catch (error) {
          observe(error, failures);
        }
        stop = undefined;
        try {
          await running;
        } catch (error) {
          if (!cancelled(error) && error !== firstFailure?.error) failures.push(error);
        }
        if (firstFailure) failures.unshift(firstFailure.error);
        if (failures.length) throw combined(failures);
      });
      controller.abort(closedReason);
      return closeJob;
    },
  };
};
