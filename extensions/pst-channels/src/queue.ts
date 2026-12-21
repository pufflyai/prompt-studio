// The Slack gateway polls its queues slowly while they are empty. Work queued in this process
// wakes it at once; work queued elsewhere waits for its next poll.
let queueChanges = 0;
const queueWaiters = new Set<() => void>();

export const queueChanged = () => {
  queueChanges++;
  for (const wake of queueWaiters) wake();
};

export const queueVersion = () => queueChanges;

/** Waits until `ms` pass, the signal aborts, or work is queued after `version` was read. */
export const waitForQueue = (version: number, ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted || version !== queueChanges) return resolve();
    const done = () => {
      clearTimeout(timer);
      queueWaiters.delete(done);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    queueWaiters.add(done);
    signal.addEventListener("abort", done, { once: true });
  });
