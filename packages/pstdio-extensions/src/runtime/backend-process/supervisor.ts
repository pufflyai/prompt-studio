import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finishRuntimeOperation, startRuntimeOperation } from "pstdio-diagnostics";
import { createWindowsProcessJob } from "pstdio-paths/windows-process-job";
import { createCommandRejection } from "../runner/command-rejection";
import { createHostCalls } from "./host-calls";
import {
  BACKEND_PROTOCOL_VERSION,
  BACKEND_STOP_GRACE_MS,
  BackendUnavailableError,
  deserializeBackendError,
  type HostToWorkerMessage,
  parseWorkerMessage,
  recordBackendStop,
  type SerializedBackendError,
  serializeBackendError,
  type WorkerToHostMessage,
} from "./protocol";
import { createImportTracker } from "./remote-values";
import { stopBackendWorkerTree } from "./stop-worker-tree";
import { type BackendInvocation, createInvoke, createScopeCleanup, type Running } from "./supervisor-invocation";
import { surfaceAllowsCommandRejection } from "./surface";
import { createWatchdog, type WatchdogOptions } from "./watchdog";
import { createWorkerMemory } from "./worker-memory";
import { startWorkerTreeObservation } from "./worker-tree-observation";

const DRAIN_DEADLINE_MS = 30_000;
// Dependencies are prepared before a worker starts, so loading only evaluates the entry.
const LOAD_DEADLINE_MS = 60_000;
// Codes the host itself reports. A worker error claiming one would read as a host decision.
const HOST_ERROR_CODES = new Set(["backend_unavailable", "backend_call_rejected"]);

const workerError = (serialized: SerializedBackendError) => {
  const error = deserializeBackendError(serialized) as Error & { code?: string };
  if (error.code && HOST_ERROR_CODES.has(error.code)) delete error.code;
  return error;
};

const sweepExitedWorkerGroup = (pid: number) => {
  if (process.platform === "win32") return;
  // A natural exit can leave the worker's original process group alive.
  try {
    process.kill(pid, 0);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {}
};

export interface BackendWorker {
  readonly definition: unknown;
  invoke(invocation: BackendInvocation): Promise<unknown>;
  /** Stops the process. Pending invocations reject with BackendUnavailableError. */
  stop(): Promise<void>;
  /** Resolves as soon as the worker can no longer answer, which can be before its process exits. */
  readonly closed: Promise<void>;
  readonly exited: Promise<number | null>;
  /** Whether an invocation is running, so an idle worker can be retired without interrupting one. */
  readonly busy: boolean;
  /** Most recent worker-reported resident memory sample. */
  readonly rssBytes: number;
  /** Monotonic time the last invocation or its retained references ended. */
  readonly idleSince: number;
}

export interface BackendWorkerOptions {
  /** Command that starts the private worker entry, such as `[execPath, "extension-backend-worker"]`. */
  command: string[];
  /** The complete child environment. Pass an allowlisted environment, never the host's own. */
  env: Record<string, string | undefined>;
  entryPath: string;
  watchdog?: WatchdogOptions;
  drainDeadlineMs?: number;
  /** The host records startup ownership before the child may load extension code. */
  onStarting?: (stop: () => Promise<void>) => void;
}

type WorkerJob = ReturnType<typeof createWindowsProcessJob>;

const stopWorkerJob = async (job: WorkerJob) => {
  const deadline = performance.now() + BACKEND_STOP_GRACE_MS;
  try {
    if (!job.hasProcesses()) return;
    job.terminate();
    while (job.hasProcesses()) {
      const remainingMs = deadline - performance.now();
      if (remainingMs <= 0) throw new Error("The extension backend worker's process job did not stop.");
      await Bun.sleep(Math.min(20, remainingMs));
    }
  } finally {
    job.close();
  }
};

const spawnWorker = (
  options: BackendWorkerOptions,
  cwd: string,
  receive: (raw: unknown) => void,
  onDisconnect: () => void,
) => {
  let job: WorkerJob | undefined;
  let admitted = false;
  try {
    if (process.platform === "win32") job = createWindowsProcessJob();
    const child = Bun.spawn(options.command, {
      cwd,
      // Bun cleans up descendants at orderly exit, including children spawned between host samples.
      env: process.platform === "win32" ? options.env : { ...options.env, BUN_FEATURE_FLAG_NO_ORPHANS: "1" },
      stdio: ["ignore", "inherit", "inherit"],
      // Its own process group, so processes extension code starts stop with it.
      detached: process.platform !== "win32",
      // A detached Windows runtime has no console to share, so each worker would open its own window.
      windowsHide: true,
      serialization: "advanced",
      ipc: receive,
      onDisconnect: () => {
        if (admitted) onDisconnect();
      },
    });
    try {
      // The trusted worker entry waits for the host's load message before running extension code.
      job?.attachLauncher(child.pid);
    } catch (error) {
      try {
        child.kill("SIGKILL");
      } catch (stopError) {
        throw new AggregateError([error, stopError], "Could not admit or stop the extension backend worker.");
      }
      throw error;
    }
    admitted = true;
    return { child, job };
  } catch (error) {
    job?.close();
    rmSync(cwd, { recursive: true, force: true });
    throw error;
  }
};

export const startBackendWorker = async (options: BackendWorkerOptions): Promise<BackendWorker> => {
  const invocations = new Map<string, Running>();
  const { closeScope, scopeCleanups } = createScopeCleanup();
  let idleSince = performance.now();
  const ready = Promise.withResolvers<void>();
  const loaded = Promise.withResolvers<unknown>();
  let stopped: BackendUnavailableError | undefined;
  let groupAnchorReply: ((pid: number | null) => void) | undefined;
  // Bun reads .env files from the working directory at startup. An empty folder keeps host files out.
  const cwd = mkdtempSync(join(tmpdir(), "pstdio-backend-"));

  const closed = Promise.withResolvers<void>();
  const fail = (error: BackendUnavailableError) => {
    stopped ??= recordBackendStop(error, () => stop(false));
    closed.resolve();
    ready.reject(error);
    loaded.reject(error);
    for (const [id, running] of invocations) {
      running.settle?.reject(error);
      closeInvocation(id, running, error);
    }
  };

  /** Returns false when the message could not be sent; the caller then has nothing to wait for. */
  const send = (message: HostToWorkerMessage) => {
    if (stopped && message.type !== "hold-group") return false;
    try {
      child.send(message);
      return true;
    } catch {
      return false;
    }
  };

  const closeInvocation = (id: string, running: Running, error?: unknown) => {
    if (!invocations.delete(id)) return;
    clearTimeout(running.drain);
    hostCalls.reject(id, error ?? new BackendUnavailableError("The invocation has finished."));
    closeScope(running);
    running.table.clear();
    if (invocations.size === 0) idleSince = performance.now();
  };

  // A settled invocation stays while either side still holds the other's references.
  const dispose = (id: string) => {
    const running = invocations.get(id);
    if (!running || running.settle || running.drain || hostCalls.busy(id) || running.table.size || running.tracker.live)
      return;
    closeInvocation(id, running);
  };

  // This closure must not retain the caller's result while the import tracker lives.
  const trackImports = (invocationId: string) =>
    createImportTracker((fnIds) => {
      if (!invocations.has(invocationId)) return;
      send({ v: BACKEND_PROTOCOL_VERSION, type: "release", invocationId, fnIds });
      dispose(invocationId);
    });

  const hostCalls = createHostCalls(send, (id) => invocations.get(id), workerError, dispose);

  const discard = (invocationId: string, running: Running) => {
    closeInvocation(invocationId, running);
    send({ v: BACKEND_PROTOCOL_VERSION, type: "discard", invocationId });
  };

  const drainInvocation = (invocationId: string, running: Running, reason: unknown) => {
    // Revoke pending callback scopes and ordinary calls. Existing cleanup references can still finish.
    running.cancelled = true;
    closeScope(running);
    hostCalls.reject(invocationId, reason);
    running.table.dispose();
    running.drain = setTimeout(() => discard(invocationId, running), options.drainDeadlineMs ?? DRAIN_DEADLINE_MS);
    running.drain.unref?.();
    send({ v: BACKEND_PROTOCOL_VERSION, type: "cancel", invocationId, reason: serializeBackendError(reason) });
  };

  const settle = (message: Extract<WorkerToHostMessage, { type: "result" }>) => {
    const { invocationId } = message;
    const running = invocations.get(invocationId);
    if (!running) return;
    if (running.drain) {
      // Discard on the owning side, without importing unused promises or waiting for garbage collection.
      discard(invocationId, running);
      return;
    }
    const resolvers = running.settle;
    if (!resolvers) return;
    running.settle = undefined;
    hostCalls.reject(invocationId, new BackendUnavailableError("The invocation has finished."));
    if (message.ok) {
      // Earlier imports can belong to callbacks or handles that are absent from this result.
      const previousImports = running.tracker.live;
      let result: unknown;
      try {
        result = hostCalls.importFrom(invocationId, message.value);
      } catch (error) {
        resolvers.reject(error);
        discard(invocationId, running);
        return;
      }
      const keepsReferences = running.tracker.live > previousImports;
      running.table.seal(undefined, keepsReferences);
      if (!keepsReferences) closeScope(running);
      resolvers.resolve(result);
    } else {
      running.table.seal();
      closeScope(running);
      const error = workerError(message.error);
      if (message.rejection && surfaceAllowsCommandRejection(running.surface))
        error.cause = createCommandRejection(message.rejection);
      resolvers.reject(error);
    }
    dispose(invocationId);
  };

  const memory = createWorkerMemory();
  const recordRss = memory.record;
  const receive = (raw: unknown) => {
    const message = parseWorkerMessage(raw);
    if (message?.type === "ready") ready.resolve();
    else if (message?.type === "loaded") {
      recordRss(message.rss);
      if (message.ok) loaded.resolve(message.value);
      else loaded.reject(workerError(message.error));
    } else if (message?.type === "result") settle(message);
    else if (message?.type === "pong") {
      recordRss(message.rss);
      watchdog.answered(message.rss);
    } else if (message?.type === "group-anchor") groupAnchorReply?.(message.pid);
    else if (message?.type === "release") {
      invocations.get(message.invocationId)?.table.release(message.fnIds);
      dispose(message.invocationId);
    } else if (message) hostCalls.handle(message);
  };

  const life = startRuntimeOperation("extension.backend.worker");
  const { child, job } = spawnWorker(options, cwd, receive, () => {
    // A worker that drops its channel can never answer again, even if its process keeps running.
    groupAnchorReply?.(null);
    fail(new BackendUnavailableError("The extension backend disconnected."));
    stopTree();
  });
  const observation = startWorkerTreeObservation(child);
  const requestGroupAnchor = () => {
    const reply = Promise.withResolvers<number | null>();
    groupAnchorReply = reply.resolve;
    if (!send({ v: BACKEND_PROTOCOL_VERSION, type: "hold-group" })) reply.resolve(null);
    return reply.promise;
  };
  let stopping: Promise<void> | undefined;
  const stopTree = (graceful = false) => {
    if (stopping) return stopping;
    watchdog.stop();
    const anchor = graceful ? requestGroupAnchor : undefined;
    const stop = job
      ? stopWorkerJob(job)
      : stopBackendWorkerTree(child, BACKEND_STOP_GRACE_MS, anchor, observation?.stop());
    stopping = stop.finally(() => {
      groupAnchorReply?.(null);
      groupAnchorReply = undefined;
    });
    void stopping.catch((error) =>
      console.warn("[pstdio-extensions] Could not stop the extension backend tree", error),
    );
    return stopping;
  };

  const watchdog = createWatchdog(
    (seq) => send({ v: BACKEND_PROTOCOL_VERSION, type: "ping", seq }),
    (reason) => {
      fail(new BackendUnavailableError(reason));
      stopTree();
    },
    options.watchdog,
  );

  const exited = child.exited.then(async (code) => {
    // One record per worker life, so memory can be compared across workers and workloads.
    finishRuntimeOperation(life, { exitCode: code, lastRssBytes: memory.last, peakRssBytes: memory.peak });
    watchdog.stop();
    fail(new BackendUnavailableError(`The extension backend exited (${code}).`));
    try {
      // Wait for retained descendants and any active Unix anchor before sweeping the original group.
      const sweep = () => sweepExitedWorkerGroup(child.pid);
      const cleanup = observation ? stopTree() : stopping;
      await Promise.all([job ? stopTree() : (cleanup?.finally(sweep) ?? sweep()), ...scopeCleanups]);
      return code;
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  void exited.catch(() => {});
  // Callers observe startup failures through `loaded`; these copies only prevent unhandled rejections.
  ready.promise.catch(() => {});
  loaded.promise.catch(() => {});

  const stop = async (graceful: boolean) => {
    fail(new BackendUnavailableError("The extension backend was stopped."));
    try {
      await stopTree(graceful).then(() => exited);
    } finally {
      await Promise.all(scopeCleanups);
    }
  };

  const invoke = createInvoke({
    invocations,
    stopped: () => stopped,
    send,
    trackImports,
    closeInvocation,
    closeScope,
    drainInvocation,
  });

  const deadline = setTimeout(
    () => fail(new BackendUnavailableError(`The extension backend did not load within ${LOAD_DEADLINE_MS / 1000} s.`)),
    LOAD_DEADLINE_MS,
  );
  try {
    options.onStarting?.(() => stop(false));
    await ready.promise;
    if (!send({ v: BACKEND_PROTOCOL_VERSION, type: "load", entryPath: options.entryPath }))
      throw stopped ?? new BackendUnavailableError("The extension backend could not be reached.");
    return {
      definition: await loaded.promise,
      closed: closed.promise,
      exited,
      stop: () => stop(true),
      invoke,
      get rssBytes() {
        return memory.last;
      },
      get busy() {
        return invocations.size > 0;
      },
      get idleSince() {
        return idleSince;
      },
    };
  } catch (error) {
    await stop(false).catch(() => {});
    throw error;
  } finally {
    clearTimeout(deadline);
  }
};

export { BackendUnavailableError } from "./protocol";
export type { BackendInvocation } from "./supervisor-invocation";
