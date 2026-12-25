import { randomUUID } from "node:crypto";
import { ReadModelError } from "./errors";
import { modelFileFields } from "./file-fields";
import { relationBuildOrder } from "./relation-compiler";
import { ModelProjectionFailure, type ModelStorage } from "./storage";
import type { CompiledBundle } from "./types";

export interface ModelContext {
  bundle: CompiledBundle;
  leases: Set<string>;
  interrupt: AbortController;
  job: Promise<void>;
  building: boolean;
  closing?: Promise<void>;
}
const yieldTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
export const waitForModel = async <T>(job: Promise<T>, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  if (!signal) return job;
  const aborted = Promise.withResolvers<never>();
  const onAbort = () => aborted.reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([job, aborted.promise]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
};

/** Active leases plus one durable admitted cache per bundle; candidates never displace a live binding. */
export class ModelBindings {
  private readonly contexts = new Map<string, ModelContext>();
  private readonly leases = new Map<string, ModelContext>();
  private readonly interrupt = new AbortController();
  private closeJob?: Promise<void>;
  constructor(private readonly storage: ModelStorage) {}

  check(signal?: AbortSignal) {
    if (this.interrupt.signal.aborted) throw new ReadModelError("model_closed");
    signal?.throwIfAborted();
  }

  get(lease: string) {
    const context = this.leases.get(lease);
    if (!context || context.closing) throw new ReadModelError("model_closed");
    return context;
  }

  lookup(id: string) {
    return this.contexts.get(id);
  }

  private async build(context: ModelContext) {
    for (const model of relationBuildOrder(context.bundle.models)) {
      for (;;) {
        this.check();
        context.interrupt.signal.throwIfAborted();
        try {
          if (modelFileFields(model).length) {
            const signal = AbortSignal.any([this.interrupt.signal, context.interrupt.signal]);
            if (await this.storage.fileStep(model, signal)) break;
          } else if (this.storage.step(model)) break;
        } catch (error) {
          if (error instanceof ModelProjectionFailure) this.storage.fault(model, error);
          throw error;
        }
        await yieldTurn();
      }
    }
  }

  ensure(context: ModelContext) {
    if (context.building) return context.job;
    if (Object.values(context.bundle.models).every((model) => this.storage.state(model).ready))
      return Promise.resolve();
    context.building = true;
    context.job = this.build(context).finally(() => {
      context.building = false;
    });
    return context.job;
  }

  private retire(context: ModelContext, check: () => void = () => {}) {
    if (context.closing) return context.closing;
    check();
    // Test the durable root before interrupting work or changing source/readiness metadata.
    if (this.storage.pinned(context.bundle)) return Promise.resolve();
    context.interrupt.abort(new DOMException("Model binding closed", "AbortError"));
    context.closing = (async () => {
      try {
        await context.job.catch(() => {});
        if (this.storage.pinned(context.bundle)) return;
        await this.storage.profiles.drainContext(context.bundle.id);
        for (const model of Object.values(context.bundle.models)) {
          check();
          if (!this.storage.stop(model)) return;
          for (;;) {
            check();
            if (this.storage.retire(model)) break;
            await yieldTurn();
          }
        }
      } finally {
        this.contexts.delete(context.bundle.id);
      }
    })();
    return context.closing;
  }

  release(lease: string) {
    if (this.interrupt.signal.aborted) return this.closeJob ?? Promise.resolve();
    const context = this.leases.get(lease);
    if (!context) return Promise.resolve();
    this.leases.delete(lease);
    context.leases.delete(lease);
    if (context.leases.size || this.storage.admitted(context.bundle) || this.storage.pinned(context.bundle))
      return Promise.resolve();
    return this.retire(context);
  }

  async acquire(
    bundle: CompiledBundle,
    declared: ReadonlySet<string>,
    guard: () => void,
    signal?: AbortSignal,
    admit = true,
  ) {
    this.check(signal);
    await this.storage.installations.recover(bundle.owner, () => this.check(signal));
    this.check(signal);
    const previous = this.contexts.get(bundle.id);
    if (previous?.closing) await previous.closing;
    this.check(signal);
    let context = this.contexts.get(bundle.id);
    if (!context) {
      this.storage.register(bundle);
      context = {
        bundle,
        leases: new Set(),
        interrupt: new AbortController(),
        job: Promise.resolve(),
        building: false,
      };
      this.contexts.set(bundle.id, context);
    }
    const lease = randomUUID();
    context.leases.add(lease);
    this.leases.set(lease, context);
    try {
      // A relay reset can dirty the bundle between the last build step and admission.
      // Keep the lease for one repair, rechecking cancellation and any pinned read first.
      for (let attempt = 0; ; attempt++) {
        await waitForModel(this.ensure(context), signal);
        this.check(signal);
        guard();
        if (!admit) return { lease, close: () => this.release(lease) };
        if (this.storage.tryAdmit(bundle)) break;
        if (attempt) throw new ReadModelError("model_not_ready");
      }
      for (const old of this.contexts.values()) {
        if (old.leases.size || this.storage.admitted(old.bundle) || this.storage.pinned(old.bundle)) continue;
        await this.retire(old);
      }
      await this.storage.retirement.prune(
        bundle.owner,
        declared,
        () =>
          new Set(
            [...this.contexts.values()].flatMap((active) =>
              Object.values(active.bundle.models).map((model) => model.id),
            ),
          ),
        () => this.check(signal),
      );
      await waitForModel(this.ensure(context), signal);
      this.check(signal);
      guard();
      return { lease, close: () => this.release(lease) };
    } catch (error) {
      await this.release(lease);
      throw error;
    }
  }

  close(owner: string, declared?: ReadonlySet<string>) {
    if (this.closeJob) return this.closeJob;
    this.interrupt.abort();
    this.closeJob = (async () => {
      const errors: unknown[] = [];
      for (const context of [...this.contexts.values()]) {
        try {
          if (
            this.storage.pinned(context.bundle) ||
            ((!declared || declared.has(context.bundle.definition.id)) && this.storage.admitted(context.bundle))
          )
            await context.job.catch(() => {});
          else await this.retire(context);
        } catch (error) {
          errors.push(error);
        }
      }
      this.contexts.clear();
      this.leases.clear();
      try {
        await this.storage.installations.recover(owner, () => {});
        if (declared)
          await this.storage.retirement.prune(
            owner,
            declared,
            () => new Set(),
            () => {},
          );
      } catch (error) {
        errors.push(error);
      }
      await this.storage.close();
      if (errors.length) throw new AggregateError(errors, "Read-model cleanup failed");
    })();
    return this.closeJob;
  }

  async reconcile(owner: string, declared: ReadonlySet<string>, check: () => void) {
    await this.storage.retirement.prune(
      owner,
      declared,
      () =>
        new Set([...this.contexts.values()].flatMap((active) => Object.values(active.bundle.models).map((m) => m.id))),
      check,
    );
    for (const context of this.contexts.values()) {
      check();
      if (!context.leases.size && !this.storage.admitted(context.bundle)) await this.retire(context, check);
    }
  }
}
