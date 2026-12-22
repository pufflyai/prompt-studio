export const waitForMemoryModel = async <T>(job: Promise<T>, signal: AbortSignal) => {
  signal.throwIfAborted();
  const aborted = Promise.withResolvers<never>();
  const onAbort = () => aborted.reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([job, aborted.promise]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
};
export const disposeMemoryModels = async (work: (() => void | Promise<void>)[]) => {
  const failures = (await Promise.allSettled(work.map((run) => Promise.resolve().then(run)))).flatMap((result) =>
    result.status === "rejected" ? [result.reason] : [],
  );
  if (failures.length) throw new AggregateError(failures, "Memory read-model cleanup failed");
};
