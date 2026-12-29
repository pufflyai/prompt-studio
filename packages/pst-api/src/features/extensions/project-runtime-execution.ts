import { AsyncLocalStorage } from "node:async_hooks";
import { apiLogger } from "../../lib/logger";
import {
  ExtensionRuntimeGenerationStaleError,
  type ProjectExtensionRuntimeSnapshot,
} from "./project-extension-runtime-snapshot";

type Snapshot = ProjectExtensionRuntimeSnapshot;
type BackendLease = { users: number; release: () => void };
const releaseBackends = (lease?: BackendLease) => {
  if (lease && --lease.users === 0) lease.release();
};

export type ExecutionIdentity = { commandId?: string; extensionId?: string };

type SnapshotOptions = ExecutionIdentity & { finishOnRetirement?: boolean };

type Execution = {
  backends?: BackendLease;
  snapshot: Snapshot;
  active: boolean;
  retired: boolean;
  streaming: boolean;
  identity: ExecutionIdentity;
  startedAt: number;
  abort: AbortController;
  generationSignal: AbortSignal;
};

const currentExecution = new AsyncLocalStorage<Execution>();
const INDEX_DRAIN_MS = 3_000;

// A retired handler keeps running until it notices its signal. Nothing it starts is admitted,
// even when the reload that retired it failed and its snapshot is still current.
const refuseRetiredCaller = (snapshot: Snapshot) => {
  if (currentExecution.getStore()?.retired) throw new ExtensionRuntimeGenerationStaleError(snapshot.project.id);
};

const describeExecution = ({ identity, snapshot, startedAt }: Execution, now: number) => ({
  command_id: identity.commandId,
  extension_id:
    identity.extensionId ?? snapshot.runtime?.commands.find(({ id }) => id === identity.commandId)?.extensionId,
  age_ms: Math.round(now - startedAt),
});

export const createProjectRuntimeExecutions = () => {
  const active = new Set<Execution>();
  let published: BackendLease | undefined;
  let installing = false;
  let drained: (() => void) | undefined;
  const resume = () => {
    installing = false;
  };
  const retire = (execution: Execution) =>
    execution.abort.abort(new ExtensionRuntimeGenerationStaleError(execution.snapshot.project.id));
  return {
    // The fallback shares the published generation. Nested invocations inherit
    // their parent's lease even if a replacement publishes while it is running.
    replaceBackends(release?: () => void) {
      const previous = published;
      published = release && { users: 1, release };
      releaseBackends(previous);
    },
    inheritedSnapshot(projectId: string) {
      const current = currentExecution.getStore();
      if (current?.active && current.snapshot.project.id === projectId && active.has(current)) return current.snapshot;
    },
    // Never install indexes underneath an admitted command that still owns the previous
    // definitions. Ordinary commands get one deadline to finish on their own generation;
    // stragglers are then retired like streams, so an old command can never hold a load back.
    async pauseInstallation() {
      installing = true;
      for (const execution of active) if (execution.streaming) retire(execution);
      if (!active.size) return resume;
      const idle = Promise.withResolvers<void>();
      drained = idle.resolve;
      const timer = setTimeout(idle.resolve, INDEX_DRAIN_MS);
      await idle.promise;
      clearTimeout(timer);
      drained = undefined;
      if (active.size) {
        const now = performance.now();
        const stragglers = [...active];
        apiLogger.warn(
          {
            event: "extensions.runtime_catalog.executions_retired",
            project_id: stragglers[0]?.snapshot.project.id,
            executions: stragglers.map((execution) => describeExecution(execution, now)),
          },
          `Retired ${stragglers.length} active executions after ${INDEX_DRAIN_MS} ms to replace extension indexes.`,
        );
        // Retirement releases synchronously, so nothing admitted remains when indexes change.
        for (const execution of stragglers) retire(execution);
      }
      return resume;
    },
    start(snapshot: Snapshot, signal?: AbortSignal, options: { streaming?: boolean } & SnapshotOptions = {}) {
      const parent = currentExecution.getStore();
      const inherited = parent?.active && active.has(parent) && parent.snapshot === snapshot;
      if (installing && !inherited) return;
      const { streaming = false, finishOnRetirement, ...identity } = options;
      const abort = new AbortController();
      const generationSignal = inherited ? AbortSignal.any([parent.generationSignal, abort.signal]) : abort.signal;
      const backends = inherited ? parent.backends : published;
      if (backends) backends.users++;
      const execution: Execution = {
        snapshot,
        abort,
        generationSignal,
        streaming,
        identity: inherited && !identity.commandId ? parent.identity : identity,
        startedAt: performance.now(),
        active: true,
        retired: false,
        backends,
      };
      active.add(execution);
      const effectiveSignal = signal ? AbortSignal.any([signal, generationSignal]) : generationSignal;
      // Retirement rejects the caller at once, even when the handler ignores its signal. A caller
      // that went away only stops holding the generation: its handler may still report the cancellation.
      const cancelled = Promise.withResolvers<never>();
      cancelled.promise.catch(() => {});
      const release = () => {
        generationSignal.removeEventListener("abort", retired);
        signal?.removeEventListener("abort", release);
        if (!execution.active) return;
        execution.active = false;
        active.delete(execution);
        // Host operations that must settle release admission immediately, but still need
        // their backend until the provider returns and its process scope closes.
        if (!finishOnRetirement) releaseBackends(backends);
        if (!active.size) drained?.();
      };
      const retired = () => {
        execution.retired = true;
        release();
        cancelled.reject(generationSignal.reason);
      };
      generationSignal.addEventListener("abort", retired, { once: true });
      signal?.addEventListener("abort", release, { once: true });
      if (generationSignal.aborted) retired();
      else if (signal?.aborted) release();
      return {
        async run<T>(invoke: (snapshot: Snapshot, signal?: AbortSignal) => Promise<T>) {
          try {
            generationSignal.throwIfAborted();
            const running = currentExecution.run(execution, invoke, snapshot, effectiveSignal);
            return await (finishOnRetirement ? running : Promise.race([running, cancelled.promise]));
          } finally {
            release();
            if (finishOnRetirement) releaseBackends(backends);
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

// Rebuilding a webview publishes a fresh snapshot without retiring its commands.
// The catalog retires the admission on contribution, index or enablement changes.
export const sameRuntimeContributions = (initial: Snapshot, latest: Snapshot) => {
  if (initial === latest) return true;
  const first = admissions.get(initial);
  const last = admissions.get(latest);
  if (!first || !last || initial.stale || latest.stale) return false;
  return first.executions === last.executions && first.current() && last.current();
};

export const runWithRuntimeSnapshot = async <T>(
  readSnapshot: () => Promise<Snapshot>,
  options: { signal?: AbortSignal; streaming?: boolean } & ExecutionIdentity,
  invoke: (snapshot: Snapshot, signal?: AbortSignal) => Promise<T>,
) => {
  const { signal, ...execution } = options;
  for (;;) {
    signal?.throwIfAborted();
    const snapshot = await readSnapshot();
    signal?.throwIfAborted();
    const admission = admissions.get(snapshot);
    if (!admission) return invoke(snapshot, signal);
    refuseRetiredCaller(snapshot);
    const inherited = admission.executions.inheritedSnapshot(snapshot.project.id) === snapshot;
    if (!inherited && !admission.current()) continue;
    const lease = admission.executions.start(snapshot, signal, execution);
    if (lease) return lease.run(invoke);
  }
};

export const runWithSelectedRuntimeSnapshot = async <T>(
  snapshot: Snapshot,
  invoke: (signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
  options?: SnapshotOptions,
) => {
  const admission = admissions.get(snapshot);
  if (!admission) return invoke(signal);
  refuseRetiredCaller(snapshot);
  const inherited = admission.executions.inheritedSnapshot(snapshot.project.id) === snapshot;
  const lease = (inherited || admission.current()) && admission.executions.start(snapshot, signal, options);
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
