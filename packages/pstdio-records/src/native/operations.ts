export class NativeOwnerClosedError extends Error {
  constructor() {
    super("Native resource owner is closed");
  }
}
export class NativeOwnerBusyError extends Error {
  constructor() {
    super("Native resource reconciliation is in progress; retry preparation");
  }
}

interface Entry {
  keys: Set<string>;
  controller: AbortController;
  done: Promise<void>;
  release?: () => void;
}

/** Native resource lifetime only. Generic record authoring never enters this owner. */
export class NativeOperations {
  private entries = new Set<Entry>();
  private reconciling = false;
  private closed = false;
  private closing: Promise<void> | undefined;
  private cleanupFailure: unknown;

  /** Admission is synchronous, including the interval before the first preparation await. */
  begin(keys: Iterable<string>, request?: AbortSignal) {
    if (this.closed) throw new NativeOwnerClosedError();
    if (this.reconciling) throw new NativeOwnerBusyError();
    request?.throwIfAborted();
    const controller = new AbortController();
    const signal = request ? AbortSignal.any([request, controller.signal]) : controller.signal;
    const done = Promise.withResolvers<void>();
    void done.promise.catch(() => {});
    const entry: Entry = { keys: new Set(keys), controller, done: done.promise };
    this.entries.add(entry);
    let active = true;
    let dispose: (() => void) | undefined;
    const finish = (error?: unknown) => {
      if (!active) return;
      active = false;
      signal.removeEventListener("abort", onAbort);
      this.entries.delete(entry);
      if (error === undefined) done.resolve();
      else done.reject(error);
    };
    const release = () => {
      if (!active) return;
      try {
        dispose?.();
        finish();
      } catch (error) {
        this.cleanupFailure = error;
        finish(error);
        throw error;
      }
    };
    const onAbort = () => {
      // Preparations finish their own I/O before releasing ownership. Returned leases can close now.
      if (!entry.release) return;
      try {
        release();
      } catch {
        // close/reconciliation observes the failed disposal; do not throw from an abort event.
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });
    return {
      signal,
      assertActive() {
        signal.throwIfAborted();
        if (!active) throw new NativeOwnerClosedError();
      },
      ready(close: () => void) {
        if (!active) throw new NativeOwnerClosedError();
        dispose = close;
        entry.release = release;
        if (signal.aborted) {
          release();
          signal.throwIfAborted();
        }
      },
      finish,
      release,
    };
  }

  roots() {
    return new Set([...this.entries].flatMap((entry) => [...entry.keys]));
  }

  /** Excludes new native preparations; already admitted work remains a cleanup root. */
  async reconcile<T>(work: (activeRoots: () => Set<string>, signal: AbortSignal) => Promise<T>) {
    if (this.cleanupFailure) throw this.cleanupFailure;
    const operation = this.begin([]);
    // An admitted owner may durably publish and release after capture. Keep its roots for this sweep.
    const admittedRoots = this.roots();
    this.reconciling = true;
    try {
      return await work(() => new Set([...admittedRoots, ...this.roots()]), operation.signal);
    } finally {
      this.reconciling = false;
      operation.finish();
    }
  }

  close(reason = new NativeOwnerClosedError()) {
    if (this.closing) return this.closing;
    this.closed = true;
    const entries = [...this.entries];
    for (const entry of entries) entry.controller.abort(reason);
    this.closing = (async () => {
      const results = await Promise.allSettled(entries.map((entry) => entry.done));
      const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (this.cleanupFailure && !errors.includes(this.cleanupFailure)) errors.push(this.cleanupFailure);
      if (errors.length) throw new AggregateError(errors, "Native resource cleanup failed");
    })();
    return this.closing;
  }
}
