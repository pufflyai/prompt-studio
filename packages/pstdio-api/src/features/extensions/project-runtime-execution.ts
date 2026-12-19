import { AsyncLocalStorage } from "node:async_hooks";
import {
  ExtensionRuntimeGenerationStaleError,
  type ProjectExtensionRuntimeSnapshot,
} from "./project-extension-runtime-snapshot";

type Snapshot = ProjectExtensionRuntimeSnapshot;
type BackendLease = { users: number; release: () => void };
const releaseBackends = (lease?: BackendLease) => {
  if (lease && --lease.users === 0) lease.release();
};

type Execution = {
  backends?: BackendLease;
  snapshot: Snapshot;
  active: boolean;
  abort?: AbortController;
  generationSignal?: AbortSignal;
};

const currentExecution = new AsyncLocalStorage<Execution>();
const INDEX_DRAIN_MS = 3_000;

export const createProjectRuntimeExecutions = (onDeferredReady?: () => void) => {
  const active = new Set<Execution>();
  let published: BackendLease | undefined;
  let installing = false;
  let drained: (() => void) | undefined;
  let blocked: Set<Execution> | undefined;
  let waitingSince: number | undefined;
  const resume = () => {
    installing = false;
  };
  return {
    // The fallback shares the published generation. Nested invocations inherit
    // their parent's lease even if a replacement publishes while it is running.
    replaceBackends(release?: () => void) {
      const previous = published;
      published = release && { users: 1, release };
      releaseBackends(previous);
    },
    clearDeferral: () => {
      blocked = undefined;
    },
    deferredSince: () => (blocked?.size ? waitingSince : undefined),
    inheritedSnapshot(projectId: string) {
      const current = currentExecution.getStore();
      if (current?.active && current.snapshot.project.id === projectId && active.has(current)) return current.snapshot;
    },
    async pauseInstallation(loadStartedAt = performance.now()) {
      if (blocked?.size) throw new Error("Extension index replacement is waiting for active commands.");
      installing = true;
      for (const execution of active) {
        execution.abort?.abort(new ExtensionRuntimeGenerationStaleError(execution.snapshot.project.id));
      }
      if (!active.size) return resume;
      // One deadline covers the entire drain, including nested work. Never install
      // indexes underneath a command that still owns the previous definitions.
      waitingSince = loadStartedAt;
      const idle = Promise.withResolvers<void>();
      drained = idle.resolve;
      const timer = setTimeout(idle.resolve, INDEX_DRAIN_MS);
      await idle.promise;
      clearTimeout(timer);
      drained = undefined;
      if (active.size) {
        blocked = new Set(active);
        resume();
        throw new Error(
          `Extension index replacement deferred for ${active.size} active executions after ${INDEX_DRAIN_MS} ms.`,
        );
      }
      return resume;
    },
    start(snapshot: Snapshot, signal?: AbortSignal, streaming?: boolean) {
      const parent = currentExecution.getStore();
      const inherited = parent?.active && active.has(parent) && parent.snapshot === snapshot;
      if (installing && !inherited) return;
      const abort = streaming ? new AbortController() : undefined;
      const parentSignal = inherited ? parent.generationSignal : undefined;
      const retirementSignals = [parentSignal, abort?.signal].filter((value) => value !== undefined);
      const generationSignal =
        retirementSignals.length <= 1 ? retirementSignals[0] : AbortSignal.any(retirementSignals);
      const backends = inherited ? parent.backends : published;
      if (backends) backends.users++;
      const execution = { snapshot, abort, generationSignal, active: true, backends };
      active.add(execution);
      const effectiveSignal =
        signal && generationSignal ? AbortSignal.any([signal, generationSignal]) : (generationSignal ?? signal);
      return {
        async run<T>(invoke: (snapshot: Snapshot, signal?: AbortSignal) => Promise<T>) {
          const release = () => {
            execution.active = false;
            active.delete(execution);
            releaseBackends(backends);
            if (blocked?.delete(execution) && !blocked.size) {
              blocked = undefined;
              if (onDeferredReady) queueMicrotask(onDeferredReady);
            }
            if (!active.size) drained?.();
          };
          try {
            const running = currentExecution.run(execution, invoke, snapshot, effectiveSignal);
            if (!generationSignal) return await running;
            const cancelled = Promise.withResolvers<never>();
            const onAbort = () => cancelled.reject(generationSignal.reason);
            generationSignal.addEventListener("abort", onAbort, { once: true });
            if (generationSignal.aborted) onAbort();
            try {
              return await Promise.race([running, cancelled.promise]);
            } finally {
              generationSignal.removeEventListener("abort", onAbort);
            }
          } finally {
            release();
          }
        },
      };
    },
  };
};

type Executions = ReturnType<typeof createProjectRuntimeExecutions>;
export type RuntimeAuthorization = <T>(extensionId: string, invoke: () => T | Promise<T>) => Promise<T>;

const admissions = new WeakMap<
  Snapshot,
  { executions: Executions; current: () => boolean; authorize: RuntimeAuthorization }
>();

export const registerRuntimeAdmission = (
  snapshot: Snapshot,
  executions: Executions,
  current: () => boolean,
  authorize: RuntimeAuthorization,
) => {
  admissions.set(snapshot, { executions, current, authorize });
};

export const authorizeRuntimeInvocation = (snapshot: Snapshot): RuntimeAuthorization =>
  admissions.get(snapshot)?.authorize ?? (async (_extensionId, invoke) => invoke());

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
    if (!admission) return invoke(snapshot, options.signal);
    const inherited = admission.executions.inheritedSnapshot(snapshot.project.id) === snapshot;
    if (!inherited && !admission.current()) continue;
    const lease = admission.executions.start(snapshot, options.signal, options.streaming);
    if (lease) return lease.run(invoke);
  }
};

export const runWithSelectedRuntimeSnapshot = async <T>(
  snapshot: Snapshot,
  invoke: (signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
) => {
  const admission = admissions.get(snapshot);
  if (!admission) return invoke(signal);
  const inherited = admission.executions.inheritedSnapshot(snapshot.project.id) === snapshot;
  const lease = (inherited || admission.current()) && admission.executions.start(snapshot, signal);
  if (!lease) throw new ExtensionRuntimeGenerationStaleError(snapshot.project.id);
  return lease.run((_snapshot, effectiveSignal) => invoke(effectiveSignal));
};

export const runtimeInvocationGuard =
  (snapshot: Snapshot, authoritySignal?: AbortSignal) =>
  async <T>(signal: AbortSignal | undefined, invoke: (signal?: AbortSignal) => Promise<T>) => {
    const effective =
      authoritySignal && signal ? AbortSignal.any([authoritySignal, signal]) : (authoritySignal ?? signal);
    authoritySignal?.throwIfAborted();
    return runWithSelectedRuntimeSnapshot(snapshot, invoke, effective);
  };
