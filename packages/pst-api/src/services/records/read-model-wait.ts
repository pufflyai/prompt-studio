/** Cancelling a waiter never cancels a binding-owned preparation shared by other readers. */
export const waitRecordModelTask = async <T>(job: Promise<T>, signal: AbortSignal): Promise<T> => {
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers<never>();
  const abort = () => cancelled.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([job, cancelled.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
};
