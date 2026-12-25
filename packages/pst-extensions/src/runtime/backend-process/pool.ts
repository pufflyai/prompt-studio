import { fileURLToPath } from "node:url";
import { isPackagedRuntime } from "pst-paths";
import {
  BackendUnavailableError,
  type BackendWorker,
  type BackendWorkerOptions,
  startBackendWorker,
} from "./supervisor";

/** The packaged CLI selects its private worker entry before it loads the API or opens the database. */
export const backendWorkerCommand = () =>
  isPackagedRuntime()
    ? [process.execPath, "extension-backend-worker"]
    : [process.execPath, "--no-env-file", fileURLToPath(new URL("./backend-worker.entry.ts", import.meta.url))];

/**
 * One lazily started worker per source generation, shared by every project that enables it. A
 * worker that can no longer answer is forgotten, and only the next request starts another: no restart loop.
 */
// A disabled or removed extension stops being called, so idle retirement also releases its worker.
// Startup can touch many tools once. Release their isolated heaps after a
// quiet minute. Busy calls, live handles and subscriptions keep their worker.
const IDLE_MS = 60_000;

// A worker that keeps crashing, hanging or failing to start gets a cooldown instead of a restart loop.
const RESTART_BUDGET = { failures: 3, windowMs: 60_000, cooldownMs: 30_000 };

interface WorkerEntry {
  starting: Promise<BackendWorker>;
  stopStarting?: () => Promise<void>;
  lastUsed: number;
  worker?: BackendWorker;
}

export const createBackendWorkerPool = (
  start: (key: string) => Omit<BackendWorkerOptions, "command">,
  { idleMs = IDLE_MS, restartBudget = RESTART_BUDGET } = {},
) => {
  const workers = new Map<string, WorkerEntry>();
  const idleStops = new Map<string, Promise<void>>();
  const failures = new Map<string, number[]>();
  const stopping = new Map<string, Set<Promise<void>>>();
  let closing: Promise<void> | undefined;
  let sweep: ReturnType<typeof setInterval> | undefined;

  const trackCleanup = (key: string, completion: Promise<void>) => {
    const pending = stopping.get(key) ?? new Set<Promise<void>>();
    pending.add(completion);
    stopping.set(key, pending);
    // Failed cleanup remains evidence until the pool closes; a missing worker is not proof of a stop.
    void completion.then(
      () => {
        pending.delete(completion);
        if (!pending.size && stopping.get(key) === pending) stopping.delete(key);
      },
      () => {},
    );
    return completion;
  };

  const stopped = (key: string) => Promise.all(stopping.get(key) ?? []).then(() => {});

  const recordFailure = (key: string) => {
    const now = performance.now();
    const recent = (failures.get(key) ?? []).filter((at) => now - at < restartBudget.windowMs);
    failures.set(key, [...recent, now]);
  };

  const coolingDown = (key: string) => {
    const recent = failures.get(key) ?? [];
    if (recent.length < restartBudget.failures) return 0;
    const wait = restartBudget.cooldownMs - (performance.now() - recent.at(-1)!);
    if (wait > 0) return wait;
    failures.delete(key);
    return 0;
  };

  const retireIdle = () => {
    const now = performance.now();
    for (const [key, { worker, lastUsed }] of workers) {
      if (!worker || worker.busy || now - Math.max(lastUsed, worker.idleSince) < idleMs) continue;
      // A retained revision can be requested again during the sweep. Keep its
      // idle stop distinct from crash cleanup, which allows immediate recovery.
      const stop = retire(key);
      idleStops.set(key, stop);
      void stop.then(
        () => idleStops.delete(key),
        () => {},
      );
    }
  };

  const acquire = (key: string) => {
    if (closing) return Promise.reject(new BackendUnavailableError("Extension backends are shutting down."));
    const now = performance.now();
    const existing = workers.get(key);
    if (existing) {
      existing.lastUsed = now;
      return existing.starting;
    }
    const wait = coolingDown(key);
    if (wait > 0)
      return Promise.reject(
        new BackendUnavailableError(
          `The extension backend stopped unexpectedly ${restartBudget.failures} times; it can start again in ${Math.ceil(wait / 1000)} s.`,
        ),
      );
    let stopStarting: (() => Promise<void>) | undefined;
    const launch = () => {
      const options = start(key);
      return startBackendWorker({
        command: backendWorkerCommand(),
        ...options,
        onStarting(stop) {
          stopStarting = stop;
          options.onStarting?.(stop);
        },
      });
    };
    const idleStop = idleStops.get(key);
    const starting = idleStop ? idleStop.then(launch) : launch();
    const entry: WorkerEntry = {
      starting,
      get stopStarting() {
        return stopStarting;
      },
      lastUsed: now,
    };
    workers.set(key, entry);
    const forget = () => {
      if (workers.get(key) !== entry) return;
      workers.delete(key);
      recordFailure(key);
    };
    void starting.then(
      (worker) => {
        entry.worker = worker;
        return worker.closed.then(() => {
          if (workers.get(key) !== entry) return;
          // Join bounded cleanup even when the process has yet to report its raw exit.
          trackCleanup(key, worker.stop());
          forget();
        });
      },
      () => {
        // Startup can reject after its forced stop failed. Preserve that stop before forgetting it.
        if (stopStarting) trackCleanup(key, stopStarting());
        forget();
      },
    );
    if (!sweep) {
      sweep = setInterval(retireIdle, Math.max(1, Math.min(idleMs, 60_000)));
      sweep.unref?.();
    }
    return starting;
  };

  /** Resolves once the worker has stopped. Await it before acquiring a changed generation's key. */
  const retire = (key: string) => {
    const entry = workers.get(key);
    if (!entry) return stopped(key);
    workers.delete(key);
    trackCleanup(
      key,
      entry.starting.then(
        (running) => running.stop(),
        () => entry.stopStarting?.(),
      ),
    );
    return stopped(key);
  };

  /** Refuses new workers while it stops the running ones; the pool can be used again afterwards. */
  const close = () => {
    if (!closing) {
      clearInterval(sweep);
      sweep = undefined;
    }
    closing ??= Promise.resolve()
      .then(async () => {
        for (const key of workers.keys()) void retire(key).catch(() => {});
        const results = await Promise.allSettled([...stopping.values()].flatMap((pending) => [...pending]));
        const failure = results.find((result) => result.status === "rejected");
        if (failure) throw failure.reason;
      })
      .finally(() => {
        idleStops.clear();
        stopping.clear();
        closing = undefined;
      });
    return closing;
  };

  return { acquire, retire, close };
};
