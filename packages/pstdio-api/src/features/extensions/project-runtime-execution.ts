import { AsyncLocalStorage } from "node:async_hooks";
import {
  ExtensionRuntimeGenerationStaleError,
  type ProjectExtensionRuntimeSnapshot,
} from "./project-extension-runtime-snapshot";

type Snapshot = ProjectExtensionRuntimeSnapshot;
type Execution = {
  snapshot: Snapshot;
  active: boolean;
  abort?: AbortController;
  settled: { promise: Promise<void>; resolve: () => void };
};

const currentExecution = new AsyncLocalStorage<Execution>();

export const createProjectRuntimeExecutions = () => {
  const active = new Set<Execution>();
  let installing = false;
  return {
    inheritedSnapshot(projectId: string) {
      const current = currentExecution.getStore();
      if (current?.active && current.snapshot.project.id === projectId && active.has(current)) return current.snapshot;
    },
    async pauseInstallation() {
      installing = true;
      const pending = [...active];
      for (const execution of pending) {
        execution.abort?.abort(new ExtensionRuntimeGenerationStaleError(execution.snapshot.project.id));
      }
      await Promise.all(pending.map(({ settled }) => settled.promise));
      return () => {
        installing = false;
      };
    },
    start(snapshot: Snapshot, signal?: AbortSignal, streaming?: boolean) {
      if (installing) return;
      const abort = streaming ? new AbortController() : undefined;
      const execution = { snapshot, abort, active: true, settled: Promise.withResolvers<void>() };
      active.add(execution);
      const effectiveSignal = signal && abort ? AbortSignal.any([signal, abort.signal]) : (abort?.signal ?? signal);
      return {
        async run<T>(invoke: (snapshot: Snapshot, signal?: AbortSignal) => Promise<T>) {
          try {
            return await currentExecution.run(execution, invoke, snapshot, effectiveSignal);
          } finally {
            execution.active = false;
            active.delete(execution);
            execution.settled.resolve();
          }
        },
      };
    },
  };
};

type Executions = ReturnType<typeof createProjectRuntimeExecutions>;
const admissions = new WeakMap<
  Snapshot,
  { executions: Executions; current: () => boolean; authorized: () => boolean }
>();

export const registerRuntimeAdmission = (
  snapshot: Snapshot,
  executions: Executions,
  current: () => boolean,
  authorized: () => boolean,
) => {
  admissions.set(snapshot, { executions, current, authorized });
};

export const runtimeExecutionIsAuthorized = (snapshot: Snapshot) => admissions.get(snapshot)?.authorized() === true;

export const runWithRuntimeSnapshot = async <T>(
  readSnapshot: () => Promise<Snapshot>,
  options: { signal?: AbortSignal; streaming?: boolean },
  invoke: (snapshot: Snapshot, signal?: AbortSignal) => Promise<T>,
) => {
  for (;;) {
    options.signal?.throwIfAborted();
    const snapshot = await readSnapshot();
    options.signal?.throwIfAborted();
    const admission = admissions.get(snapshot);
    if (!admission || admission.executions.inheritedSnapshot(snapshot.project.id) === snapshot)
      return invoke(snapshot, options.signal);
    if (!admission.current()) continue;
    const lease = admission.executions.start(snapshot, options.signal, options.streaming);
    if (lease) return lease.run(invoke);
  }
};
