export const createSessionQueueLifecycle = () => {
  const pending = new Set<Promise<void>>();
  let closing = false;

  // Closing the queue drains work that it already accepted. Host shutdown
  // also prevents pending launches from entering a retiring provider.
  const shutdown = new AbortController();
  const isClosing = () => closing || shutdown.signal.aborted;

  return {
    beginHostShutdown: () => shutdown.abort(),
    hostShutdown: shutdown.signal,
    isClosing,
    run(operation: () => Promise<void>) {
      if (isClosing()) return Promise.resolve();
      const task = operation();
      pending.add(task);
      void task.then(
        () => pending.delete(task),
        () => pending.delete(task),
      );
      return task;
    },
    async close() {
      // New work stays in the durable queue for the next app instance.
      closing = true;
      await Promise.allSettled(pending);
    },
  };
};
