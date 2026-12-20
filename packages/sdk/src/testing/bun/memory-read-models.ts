import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  JsonObject,
  RecordModelBinding,
  RecordModelCursor,
  RecordModelReadAt,
  RecordModelSelection,
  RecordReadModelBundle,
  RecordReadModels,
} from "pst-api-contracts/extension-kernel";
import { type ModelBundle, ReadModelEngine } from "pstdio-records";
import { ownMemoryReadModelApi } from "./memory-read-model-api";
import { initializeMemoryModelCatalog } from "./memory-read-model-declarations";
import { MemoryModelInputCapture, memoryModelError, ownMemoryModelObject } from "./memory-read-model-inputs";
import { disposeMemoryModels as dispose, waitForMemoryModel as wait } from "./memory-read-model-lifetime";
import type {
  MemoryModelBinding as Binding,
  MemoryModelCurrent as Current,
  MemoryReadModelsInput as Input,
} from "./memory-read-model-types";
import { watchMemoryReadModel } from "./memory-read-model-watch";

class MemoryReadModels {
  private readonly root?: string;
  private readonly lifetime = new AbortController();
  private readonly engine: ReadModelEngine;
  private readonly captures: MemoryModelInputCapture;
  private readonly definitions: readonly RecordReadModelBundle[];
  private readonly bundles = new Map<string, ModelBundle>();
  private readonly publicBundles = new Map<string, RecordReadModelBundle>();
  private readonly bindings = new Map<RecordModelBinding, Binding>();
  private readonly jobs = new Set<Promise<unknown>>();
  private readonly watches = new Set<() => Promise<void>>();
  private initialized = false;
  private closing?: Promise<void>;

  constructor(private readonly input: Input) {
    this.definitions = input.definitions;
    this.root = input.definitions.length ? mkdtempSync(join(tmpdir(), "pstdio-memory-models-")) : undefined;
    this.engine = new ReadModelEngine({
      store: input.store,
      owner: input.owner,
      bundles: [],
      valueRoot: this.root,
      observe: input.observe,
      checkInputs: (revision) => this.captures.check(revision),
    });
    this.captures = new MemoryModelInputCapture({
      engine: this.engine,
      bundles: this.bundles,
      publicBundles: this.publicBundles,
      clock: () => ReadModelEngine.sourceClock(input.store),
      port: input.inputs,
    });
  }

  private initialize() {
    if (this.initialized) return;
    initializeMemoryModelCatalog({
      projectId: this.input.projectId,
      engine: this.engine,
      definitions: this.definitions,
      publicBundles: this.publicBundles,
      bundles: this.bundles,
      kindName: this.input.kindName,
      qualified: this.input.qualified,
    });
    this.initialized = true;
  }

  private check(signal?: AbortSignal) {
    if (this.lifetime.signal.aborted) throw memoryModelError("model_closed");
    signal?.throwIfAborted();
  }

  private run<T>(signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>) {
    const active = signal ? AbortSignal.any([this.lifetime.signal, signal]) : this.lifetime.signal;
    const job = (async () => {
      this.check(active);
      await this.input.ready();
      this.check(active);
      this.initialize();
      return work(active);
    })();
    return this.track(job);
  }

  private track<T>(job: Promise<T>) {
    this.jobs.add(job);
    void job.then(
      () => this.jobs.delete(job),
      () => this.jobs.delete(job),
    );
    return job;
  }

  private binding(id: RecordModelBinding) {
    const binding = this.bindings.get(id);
    if (!binding?.consumer || binding.closing) throw memoryModelError("model_closed");
    return binding;
  }

  private async prepared(
    definition: ModelBundle,
    explicit: JsonObject,
    signal: AbortSignal,
    at?: string,
  ): Promise<Current> {
    const inputs = await this.captures.capture(definition, explicit, signal);
    let core: Current["core"] | undefined;
    try {
      core = await this.engine.prepareRevision(definition, { parameters: inputs.parameters, at }, { signal });
      this.check(signal);
      if (at) this.engine.assertRead(at);
      this.captures.check(inputs.revision);
      return { core, inputs };
    } catch (error) {
      try {
        await dispose([() => core?.close(), inputs.close]);
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], "Memory model preparation and cleanup failed");
      }
      throw error;
    }
  }

  private release(binding: Binding) {
    if (binding.closing) return binding.closing;
    if (--binding.refs) return Promise.resolve();
    binding.detach();
    binding.lifetime.abort(memoryModelError("model_closed"));
    binding.closing = (async () => {
      try {
        await binding.refresh?.catch(() => {});
        await dispose([binding.current.core.close, binding.current.inputs.close]);
      } finally {
        this.bindings.delete(binding.id);
      }
    })();
    return binding.closing;
  }

  private closeBinding(binding: Binding) {
    if (!binding.consumer) return binding.closing ?? Promise.resolve();
    binding.consumer = false;
    return this.release(binding);
  }

  private refresh(binding: Binding) {
    if (binding.refresh) return binding.refresh;
    try {
      this.captures.check(binding.current.inputs.revision);
      return Promise.resolve();
    } catch (error) {
      if (
        !error ||
        typeof error !== "object" ||
        !("code" in error) ||
        !["model_read_stale", "model_source_changed"].includes(String(error.code))
      )
        throw error;
    }
    const signal = AbortSignal.any([this.lifetime.signal, binding.lifetime.signal]);
    binding.refresh = this.track(
      (async () => {
        const next = await this.prepared(binding.definition, binding.explicit, signal);
        const previous = binding.current;
        binding.current = next;
        await dispose([previous.core.close, previous.inputs.close]);
      })().finally(() => {
        binding.refresh = undefined;
      }),
    );
    return binding.refresh;
  }

  private async selectBinding(
    binding: Binding,
    input: Omit<Parameters<RecordReadModels["select"]>[0], "binding">,
    signal: AbortSignal,
  ) {
    if (!input.at) await wait(this.refresh(binding), signal);
    this.check(signal);
    const selected = await this.engine.select(
      { ...input, binding: binding.current.core.binding },
      { signal, inputs: binding.current.inputs.revision },
    );
    return {
      ...selected,
      selection: selected.selection as RecordModelSelection,
      at: selected.at as RecordModelReadAt,
      observed: this.observation(selected.observed),
    };
  }

  private observation(value: string | undefined) {
    if (value === undefined) throw memoryModelError("model_source_changed", "Commit observation is unavailable");
    return value;
  }

  private readonly implementation: RecordReadModels = {
    prepare: (request, options) =>
      this.run(options?.signal, async (signal) => {
        const owned = structuredClone(request);
        const definition = this.bundles.get(owned.bundle);
        if (!definition) throw memoryModelError("model_input_invalid", "Undeclared read-model bundle");
        if (owned.at) this.engine.assertRead(owned.at);
        const explicit = ownMemoryModelObject(owned.parameters ?? {});
        const current = await this.prepared(definition, explicit, signal, owned.at);
        const id = crypto.randomUUID() as RecordModelBinding;
        const binding: Binding = {
          id,
          definition,
          explicit,
          current,
          lifetime: new AbortController(),
          consumer: true,
          refs: 1,
          detach() {},
        };
        this.bindings.set(id, binding);
        const abort = () => {
          void this.closeBinding(binding).catch(() => {});
        };
        signal.addEventListener("abort", abort, { once: true });
        binding.detach = () => signal.removeEventListener("abort", abort);
        if (signal.aborted) {
          await this.closeBinding(binding);
          signal.throwIfAborted();
        }
        return { binding: id, fingerprint: current.core.fingerprint, close: () => this.closeBinding(binding) };
      }),
    select: (request, options) =>
      this.run(options?.signal, (signal) =>
        this.selectBinding(this.binding(request.binding), structuredClone(request), signal),
      ),
    project: (request, options) =>
      this.run(options?.signal, async (signal) => {
        const page = await this.engine.project(structuredClone(request), { signal });
        const { after, ...rest } = page;
        return {
          ...rest,
          rows: page.rows.map((row) => ({ ...row, id: this.input.local(row.id) })),
          at: page.at as RecordModelReadAt,
          observed: this.observation(page.observed),
          ...(after ? { after: after as RecordModelCursor } : {}),
        };
      }),
    summarize: (request, options) =>
      this.run(options?.signal, async (signal) => {
        const summary = await this.engine.summarize(structuredClone(request), { signal });
        return { ...summary, at: summary.at as RecordModelReadAt, observed: this.observation(summary.observed) };
      }),
    validate: (request, options) =>
      this.run(options?.signal, (signal) => this.engine.validate(structuredClone(request), { signal })),
    watch: (request, observer, options) => {
      const owned = structuredClone(request);
      const watch = watchMemoryReadModel({
        signal: this.lifetime.signal,
        consumer: options?.signal,
        observer,
        open: (signal) =>
          this.run(signal, async () => {
            const binding = this.binding(owned.binding);
            binding.refs++;
            let closed = false;
            return {
              read: async (active: AbortSignal) => {
                if (closed) throw memoryModelError("model_closed");
                const selected = await this.run(active, (current) => this.selectBinding(binding, owned, current));
                return this.api.project(
                  { selection: selected.selection, fields: owned.fields, limit: owned.limit, offset: owned.offset },
                  { signal: active },
                );
              },
              check: (at: RecordModelReadAt, active: AbortSignal) => {
                this.check(active);
                this.engine.assertRead(at);
              },
              watch: (changed: (error?: unknown) => void) => {
                const stop = this.engine.onChange(changed);
                try {
                  const settings = Object.values(binding.definition.inputs ?? {}).some(
                    ({ source }) => source !== "parameter" && "setting" in source,
                  );
                  const external = settings
                    ? this.input.inputs?.watch(structuredClone(this.publicBundles.get(binding.definition.id)!), changed)
                    : undefined;
                  return () => {
                    stop();
                    external?.();
                  };
                } catch (error) {
                  stop();
                  throw error;
                }
              },
              close: () => {
                if (closed) return Promise.resolve();
                closed = true;
                return this.release(binding);
              },
            };
          }),
      });
      this.watches.add(watch.close);
      void watch.closed.then(
        () => this.watches.delete(watch.close),
        () => this.watches.delete(watch.close),
      );
      return watch;
    },
  };

  readonly api = ownMemoryReadModelApi(this.implementation);

  close() {
    if (this.closing) return this.closing;
    const bindings = [...this.bindings.values()];
    const jobs = [...this.jobs];
    this.lifetime.abort(memoryModelError("model_closed"));
    this.closing = (async () => {
      const errors = (await Promise.allSettled([...this.watches].map((close) => close()))).flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      );
      // The admitted work may leave its maps while another disposer is still draining.
      for (const result of await Promise.allSettled(jobs))
        if (result.status === "rejected" && result.reason instanceof AggregateError) errors.push(result.reason);
      try {
        await dispose(
          bindings.map((binding) => () => {
            binding.consumer = false;
            if (!binding.closing) binding.refs = 1;
            return this.release(binding);
          }),
        );
      } catch (error) {
        errors.push(error);
      }
      try {
        await this.engine.close();
      } catch (error) {
        errors.push(error);
      }
      try {
        if (this.root) await rm(this.root, { recursive: true, force: true });
      } catch (error) {
        errors.push(error);
      }
      if (errors.length) throw new AggregateError(errors, "Memory read-model fixture cleanup failed");
    })();
    return this.closing;
  }
}

export const createMemoryRecordModels = (input: Input) => new MemoryReadModels(input);
