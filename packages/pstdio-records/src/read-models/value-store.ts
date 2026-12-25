import type { JsonObject } from "../core/types";
import type { Store } from "../store/store";
import { ReadModelError } from "./errors";
import { modelFileFields } from "./file-fields";
import type { CompiledModel } from "./types";
import { type ModelValueRef, ModelValueUnavailable } from "./value-file-io";
import { ModelValueFiles, type PreparedModelValue, type RetiredModelValue } from "./value-files";
import { ModelValueState } from "./value-state";

export type ModelPreparedValues = ReadonlyMap<string, PreparedModelValue>;
export type ModelLeasedValue = Awaited<ReturnType<ModelValueFiles["lease"]>>;

/** One actual Store/owner pool; SQL owns current refs and files own every payload version. */
export class ModelValueStore {
  private readonly state: ModelValueState;
  private files?: ModelValueFiles;
  private initialized = false;
  private closeJob?: Promise<void>;

  constructor(
    private readonly store: Store,
    owner: string,
    private readonly root?: string,
  ) {
    this.state = new ModelValueState(store, owner);
  }

  private check() {
    if (this.closeJob) throw new ReadModelError("model_closed");
  }

  assertAvailable() {
    this.check();
    if (!this.root)
      throw new ReadModelError("model_shape_unsupported", "This profile needs its owner-bound value-file root");
    this.files ??= new ModelValueFiles(this.root);
  }

  initialize() {
    this.assertAvailable();
    if (this.initialized) return;
    this.state.initialize();
    this.initialized = true;
  }

  async prepare(model: CompiledModel, fields: JsonObject, signal: AbortSignal): Promise<ModelPreparedValues> {
    if (!modelFileFields(model).length) return new Map();
    this.initialize();
    const prepared = new Map<string, PreparedModelValue>();
    try {
      for (const field of modelFileFields(model)) {
        signal.throwIfAborted();
        const value = fields[field];
        if (value === undefined || value === null) continue;
        prepared.set(
          field,
          await this.files!.prepare(value, {
            signal,
            reusePublished: true,
            beforePublish: (ref, operation) => this.state.prepared(ref, operation),
          }),
        );
      }
      return prepared;
    } catch (error) {
      this.release(prepared);
      throw error;
    }
  }

  release(prepared: ModelPreparedValues) {
    for (const value of prepared.values()) value.close();
  }

  prepareValue(value: string, signal?: AbortSignal) {
    this.initialize();
    return this.files!.prepare(value, {
      signal,
      beforePublish: (ref, operation) => this.state.prepared(ref, operation),
    });
  }

  identity(value: string) {
    this.assertAvailable();
    return this.files!.identity(value);
  }

  async recoverPreparation(ref: ModelValueRef, signal: AbortSignal) {
    this.initialize();
    let after = "";
    for (;;) {
      signal.throwIfAborted();
      const candidates = this.state.matchingPreparations(ref, after);
      for (const { operation } of candidates) {
        const value = this.files!.preparation(ref, operation);
        if (value !== undefined)
          return this.files!.prepare(value, {
            signal,
            beforePublish: (prepared, id) => this.state.prepared(prepared, id),
          });
      }
      if (candidates.length < 500) return undefined;
      after = candidates.at(-1)!.operation;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  retainRef(root: string, ref: ModelValueRef) {
    this.state.root(root, ref);
  }

  unroot(root: string) {
    this.state.unroot(root);
  }

  /** Existing checked Store plan only; no file operation or nested plan occurs here. */
  publish(model: CompiledModel, item: string, prepared: ModelPreparedValues) {
    this.state.replace(model.id, item, prepared);
  }

  forget(model: string, item: string) {
    this.initialized ||= this.state.present();
    if (this.initialized) this.state.forget(model, item);
  }

  references(model: CompiledModel, item: string, fields: readonly string[]) {
    this.initialize();
    const present = new Map(this.state.references(model.id, item).map((entry) => [entry.field, entry.ref]));
    return fields.map((field) => {
      const ref = present.get(field);
      if (!ref) throw new ModelValueUnavailable(new Error("Selected value has no immutable reference"));
      return { field, ref };
    });
  }

  lease(ref: ModelValueRef, signal?: AbortSignal) {
    this.assertAvailable();
    return this.files!.lease(ref, signal);
  }

  private async sweep(check: () => void) {
    if (!this.root || (!this.initialized && !this.state.present())) return;
    this.files ??= new ModelValueFiles(this.root);
    for (const page of [
      (after: string) => this.state.preparations(after),
      (after: string) => this.state.objects(after),
    ]) {
      let after = "";
      for (;;) {
        check();
        await this.store.durable();
        const candidates = page(after);
        if (!candidates.length) break;
        await this.files.retire({
          candidates: () => candidates,
          unreferenced: (entry: RetiredModelValue) => this.state.unreferenced(entry),
          removed: (entry: RetiredModelValue) => this.state.removed(entry),
        });
        const last = candidates.at(-1)!;
        after = last.operation ?? last.ref.sha256;
        if (candidates.length < 500) break;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
  }

  collect(check: () => void) {
    this.check();
    return this.sweep(check);
  }

  close() {
    if (this.closeJob) return this.closeJob;
    this.closeJob = (async () => {
      try {
        await this.sweep(() => {});
      } finally {
        await this.files?.close();
      }
    })();
    return this.closeJob;
  }
}
