import type { Json } from "../core/types";
import { ReadModelError } from "./errors";
import { ModelValueIO, type ModelValueRef } from "./value-file-io";

export interface PreparedModelValue {
  ref: ModelValueRef;
  operation: string | null;
  close(): void;
}
export interface RetiredModelValue {
  ref: ModelValueRef;
  operation?: string;
}
const waitForSweep = async (job: Promise<void>, signal: AbortSignal) => {
  signal.throwIfAborted();
  const aborted = Promise.withResolvers<never>();
  const abort = () => aborted.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try {
    await Promise.race([job, aborted.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
};

/** Owns prepared-file leases and fences retirement against new publication; no payload is kept in SQL. */
export class ModelValueFiles {
  private readonly io: ModelValueIO;
  private readonly interrupt = new AbortController();
  private readonly leases = new Map<string, number>();
  private readonly preparations = new Set<string>();
  private readonly jobs = new Set<Promise<unknown>>();
  private sweep?: Promise<void>;
  private closeJob?: Promise<void>;

  constructor(root: string) {
    this.io = new ModelValueIO(root);
  }

  private check(signal?: AbortSignal) {
    if (this.interrupt.signal.aborted) throw new ReadModelError("model_closed");
    signal?.throwIfAborted();
  }

  private track<T>(job: Promise<T>) {
    this.jobs.add(job);
    void job.then(
      () => this.jobs.delete(job),
      () => this.jobs.delete(job),
    );
    return job;
  }

  private hold(ref: ModelValueRef) {
    this.leases.set(ref.sha256, (this.leases.get(ref.sha256) ?? 0) + 1);
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      const current = this.leases.get(ref.sha256);
      if (current === undefined) return;
      if (current > 1) this.leases.set(ref.sha256, current - 1);
      else this.leases.delete(ref.sha256);
    };
  }

  prepare(
    value: Json,
    options: {
      signal?: AbortSignal;
      reusePublished?: boolean;
      beforePublish: (ref: ModelValueRef, operation: string) => void;
    },
  ): Promise<PreparedModelValue> {
    this.check(options.signal);
    const captured = this.io.snapshot(value);
    const signal = AbortSignal.any(
      [this.interrupt.signal, options.signal].filter((value): value is AbortSignal => !!value),
    );
    return this.track(
      (async () => {
        while (this.sweep) await waitForSweep(this.sweep, signal);
        this.check(signal);
        const { ref, bytes } = captured;
        const operation = this.io.operationId();
        const release = this.hold(ref);
        this.preparations.add(operation);
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          this.preparations.delete(operation);
          release();
        };
        try {
          // A leased, verified file already has a durable identity. Row publication
          // can adopt it directly. Recovery and profile roots always need an operation.
          let journaled = false;
          const journal = () => {
            options.beforePublish(ref, operation);
            journaled = true;
          };
          if (!options.reusePublished) journal();
          await this.io.publish(ref, bytes, operation, signal, options.reusePublished ? journal : undefined);
          this.check(signal);
          return { ref, operation: journaled ? operation : null, close };
        } catch (error) {
          close();
          throw error;
        }
      })(),
    );
  }

  read(ref: ModelValueRef) {
    this.check();
    return this.io.read(ref);
  }

  identity(value: Json) {
    return this.io.snapshot(value).ref;
  }

  preparation(ref: ModelValueRef, operation: string) {
    this.check();
    // The verified bytes are captured synchronously before their producer can unlink its temporary file.
    return this.io.readPreparation(ref, operation);
  }

  /** Source snapshots pin the selected immutable version even after its mutable row ref changes. */
  lease(input: ModelValueRef, signal?: AbortSignal) {
    this.check(signal);
    const ref = Object.freeze({ ...input });
    const active = AbortSignal.any([this.interrupt.signal, signal].filter((value): value is AbortSignal => !!value));
    // Reserve the selected version before the first await: a running sweep may see its row replaced.
    const close = this.hold(ref);
    return this.track(
      (async () => {
        try {
          while (this.sweep) await waitForSweep(this.sweep, active);
          this.check(active);
          return { ref, value: this.io.read(ref), close };
        } catch (error) {
          close();
          throw error;
        }
      })(),
    );
  }

  /** SQL-backed callbacks inspect one bounded page and acknowledge only successful local deletion. */
  retire(input: {
    candidates: () => readonly RetiredModelValue[];
    unreferenced: (entry: RetiredModelValue) => boolean;
    removed: (entry: RetiredModelValue) => void;
  }) {
    this.check();
    if (this.sweep) return this.sweep;
    // Install the fence before invoking any callback or yielding. Already-prepared leases remain roots.
    const finished = Promise.withResolvers<void>();
    this.sweep = finished.promise;
    const job = (async () => {
      try {
        const candidates = input.candidates();
        if (candidates.length > 500) throw new Error("Read-model file retirement needs a bounded page");
        for (const entry of candidates) {
          this.check();
          if (entry.operation ? this.preparations.has(entry.operation) : this.leases.has(entry.ref.sha256)) continue;
          if (!input.unreferenced(entry)) continue;
          if (entry.operation) await this.io.removePreparation(entry.ref, entry.operation);
          else await this.io.remove(entry.ref);
          input.removed(entry);
        }
        finished.resolve();
      } catch (error) {
        finished.reject(error);
      } finally {
        this.sweep = undefined;
      }
    })();
    this.track(job);
    void finished.promise.catch(() => {});
    return finished.promise;
  }

  close() {
    if (this.closeJob) return this.closeJob;
    this.interrupt.abort(new ReadModelError("model_closed"));
    this.closeJob = (async () => {
      await Promise.allSettled([...this.jobs]);
      this.leases.clear();
      this.preparations.clear();
    })();
    return this.closeJob;
  }
}
