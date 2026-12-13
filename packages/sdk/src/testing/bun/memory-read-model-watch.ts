import type { RecordModelReadAt, RecordModelWindow, RecordReadModels } from "pstdio-api-contracts/extension-kernel";

const stale = (error: unknown) =>
  !!error && typeof error === "object" && "code" in error && error.code === "model_read_stale";

export interface MemoryModelWatchLease {
  read(signal: AbortSignal): Promise<RecordModelWindow>;
  check(at: RecordModelReadAt, signal: AbortSignal): void;
  watch(changed: (error?: unknown) => void): () => void;
  close(): Promise<void>;
}

/** One dirty bit and one real read; physical close waits for initial preparation and borrowed leases. */
export const watchMemoryReadModel = (input: {
  signal: AbortSignal;
  consumer?: AbortSignal;
  observer: Parameters<RecordReadModels["watch"]>[1];
  open(signal: AbortSignal): Promise<MemoryModelWatchLease>;
}) => {
  const ready = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  void ready.promise.catch(() => {});
  void closed.promise.catch(() => {});
  const lifetime = new AbortController();
  const signal = AbortSignal.any([lifetime.signal, input.signal, ...(input.consumer ? [input.consumer] : [])]);
  let lease: MemoryModelWatchLease | undefined;
  let task: Promise<void> | undefined;
  let finishing: Promise<void> | undefined;
  let stopped = false;
  let dirty = true;
  let delivered = false;
  let sequence = 0;
  const cleanup: (() => void)[] = [];
  const errors: unknown[] = [];

  const finish = () => {
    finishing ??= (async () => {
      for (const stop of cleanup.splice(0).reverse()) {
        try {
          stop();
        } catch (error) {
          errors.push(error);
        }
      }
      try {
        await lease?.close();
      } catch (error) {
        errors.push(error);
      }
      if (errors.length) closed.reject(new AggregateError(errors, "Memory model watch cleanup failed"));
      else closed.resolve();
    })();
    return finishing;
  };
  const stop = (error?: unknown, report = false) => {
    if (stopped) return;
    stopped = true;
    lifetime.abort(error ?? new DOMException("Model watch closed", "AbortError"));
    if (!delivered) ready.reject(signal.reason);
    if (report) {
      try {
        input.observer.error(error);
      } catch (failure) {
        errors.push(failure);
      }
    }
    if (!task) void finish();
  };
  const deliver = (page: RecordModelWindow) => {
    if (stopped || dirty) return;
    lease!.check(page.at, signal);
    input.observer.next({ ...page, seq: ++sequence });
    if (!delivered) {
      delivered = true;
      ready.resolve();
    }
  };
  const read = async () => {
    while (dirty && !stopped) {
      dirty = false;
      try {
        const page = await lease!.read(signal);
        deliver(page);
      } catch (error) {
        if (stopped || signal.aborted) return;
        if (!stale(error)) throw error;
        dirty = true;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
  };
  const launch = (work: () => Promise<void>) => {
    task = Promise.resolve().then(work);
    void task.then(
      () => {
        task = undefined;
        if (stopped) void finish();
        else if (lease && dirty) launch(read);
      },
      (error) => {
        task = undefined;
        if (stopped) void finish();
        else stop(error, !signal.aborted);
      },
    );
  };
  const wake = (error?: unknown) => {
    if (error) {
      stop(error, true);
      return;
    }
    if (stopped) return;
    dirty = true;
    if (lease && !task) launch(read);
  };
  const abort = () => stop(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  cleanup.push(() => signal.removeEventListener("abort", abort));
  launch(async () => {
    signal.throwIfAborted();
    lease = await input.open(signal);
    signal.throwIfAborted();
    cleanup.push(lease.watch(wake));
  });
  return {
    ready: ready.promise,
    closed: closed.promise,
    async close() {
      stop();
      await closed.promise;
    },
  };
};
