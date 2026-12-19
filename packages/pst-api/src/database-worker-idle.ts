type WorkerIdleWaiter = (maxMs: number) => Promise<void>;
let waitForWorkers: WorkerIdleWaiter | undefined;

// The worker provider owns its live worker inventory. Synchronous SQLite has no in-flight worker
// statement to wait for, and must not import the legacy engine merely to take the fatal-close path.
export const registerDatabaseWorkerIdleWaiter = (wait: WorkerIdleWaiter) => {
  waitForWorkers = wait;
};
export const waitForAppDatabaseWorkersIdle = (maxMs: number) => waitForWorkers?.(maxMs) ?? Promise.resolve();
