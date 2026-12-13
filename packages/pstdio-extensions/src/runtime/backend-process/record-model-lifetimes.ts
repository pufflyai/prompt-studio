import type { RecordReadModels } from "pstdio-api-contracts/extension-kernel";

type Open = (args: unknown[]) => Promise<unknown>;
type Prepared = Awaited<ReturnType<RecordReadModels["prepare"]>>;
type Watch = ReturnType<RecordReadModels["watch"]>;
type Observer = Parameters<RecordReadModels["watch"]>[1];
type Options = Parameters<RecordReadModels["watch"]>[2];

// The function table's exported close is one-shot. Join it here before another RPC can return early.
export const prepareRecordModel = async (open: Open, args: unknown[]) => {
  const prepared = (await open(args)) as Prepared;
  let closing: Promise<void> | undefined;
  return {
    binding: prepared.binding,
    fingerprint: prepared.fingerprint,
    close() {
      closing ??= Promise.resolve().then(() => prepared.close());
      void closing.catch(() => {});
      return closing;
    },
  };
};

/** A local delivery lifetime; binding authority and refresh ordering remain on the host. */
export const watchRecordModel = (
  open: Open,
  [input, suppliedObserver, suppliedOptions]: unknown[],
  parent: AbortSignal,
) => {
  const observer = suppliedObserver as Observer;
  const options = suppliedOptions as Options;
  const lifetime = new AbortController();
  const signal = AbortSignal.any([parent, lifetime.signal, ...(options?.signal ? [options.signal] : [])]);
  const ready = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const opening = Promise.withResolvers<Watch>();
  const failures: unknown[] = [];
  const reportingFailures: unknown[] = [];
  let reported = Promise.resolve();
  let closed = false;
  let closing: Promise<void> | undefined;
  const remember = (error: unknown) => {
    if (!failures.includes(error)) failures.push(error);
  };
  const drain = async () => {
    try {
      const handle = await opening.promise.catch((error) => {
        remember(error);
        return undefined;
      });
      if (handle) {
        const results = await Promise.allSettled([Promise.resolve().then(() => handle.close()), handle.closed]);
        for (const result of results) if (result.status === "rejected") remember(result.reason);
      }
    } catch (error) {
      remember(error);
    } finally {
      signal.removeEventListener("abort", aborted);
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, "Read model watch and cleanup failed");
  };
  const retire = (reason: unknown, report: boolean) => {
    if (closing) return closing;
    const completion = Promise.withResolvers<void>();
    closing = completion.promise;
    void closing.catch(() => {});
    closed = true;
    ready.reject(reason);
    lifetime.abort(reason);
    if (report) {
      try {
        reported = Promise.resolve(observer.error(reason)).catch((error: unknown) => {
          reportingFailures.push(error);
        });
      } catch (error) {
        reportingFailures.push(error);
      }
    }
    // Reporting may await close(). Physical cleanup must never wait for that callback.
    void drain().then(completion.resolve, completion.reject);
    void Promise.allSettled([closing, reported]).then(() => {
      const errors = [...new Set([...failures, ...reportingFailures])];
      if (errors.length === 1) ended.reject(errors[0]);
      else if (errors.length) ended.reject(new AggregateError(errors, "Read model watch and cleanup failed"));
      else ended.resolve();
    });
    return closing;
  };
  const fail = (error: unknown) => {
    if (closed) return;
    remember(error);
    retire(error, true);
    return reported;
  };
  const aborted = () => {
    retire(signal.reason, false);
  };
  const close = () => retire(new Error("Read model watch closed"), false);
  const deliver: Observer = {
    next(update) {
      if (closed || signal.aborted) return;
      try {
        // A callback may return a Promise even though the public observer has a void result.
        return Promise.resolve(observer.next(update)).then(() => {
          if (!closed && !signal.aborted) ready.resolve();
        }, fail);
      } catch (error) {
        return fail(error);
      }
    },
    error: fail,
  };
  void ready.promise.catch(() => {});
  void opening.promise.then((handle) => {
    void handle.ready.catch(fail);
    void handle.closed.then(() => {
      if (!closed) fail(new Error("Read model watch closed unexpectedly"));
    }, fail);
  }, fail);
  if (signal.aborted) {
    aborted();
    opening.reject(signal.reason);
  } else {
    signal.addEventListener("abort", aborted, { once: true });
    try {
      opening.resolve(open([input, deliver, { ...options, signal }]) as Promise<Watch>);
    } catch (error) {
      opening.reject(error);
    }
  }
  void ended.promise.catch(() => {});
  return { ready: ready.promise, closed: ended.promise, close };
};
