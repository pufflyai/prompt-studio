import { randomUUID } from "node:crypto";
import type {
  JsonObject,
  RecordModelBinding,
  RecordModelCursor,
  RecordModelReadAt,
  RecordModelSelection,
  RecordReadModels,
} from "pst-api-contracts/extension-kernel";
import { ReadModelEngine } from "pstdio-records";
import { recordsBusy } from "./admission";
import { localId } from "./identity";
import type { RecordModelBindingState as Binding, PreparedRecordModel as Prepared } from "./read-model-binding";
import { ownRecordModelDeclarations, qualifyRecordModelDeclaration } from "./read-model-declarations";
import { recordModelError } from "./read-model-inputs";
import { RecordModelPreparations } from "./read-model-preparations";
import { checkAdmittedRecordModelRevision, checkRecordModelRevision } from "./read-model-revisions";
import { recordModelSourceLayouts } from "./read-model-source-layout";
import { checkRecordModelSources } from "./read-model-source-revision";
import type { RecordModelDeclarationSnapshot, RecordReadModelManagerInput } from "./read-model-types";
import { boundRecordModelOwner } from "./read-model-types";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

/** Private host controller. Only the explicit plain API facade crosses an extension boundary. */
export class RecordReadModelController {
  readonly engine: ReadModelEngine;
  readonly signal: AbortSignal;
  private readonly preparations: RecordModelPreparations;
  private readonly lifetime = new AbortController();
  private readonly bindings = new Map<RecordModelBinding, Binding>();
  private readonly jobs = new Set<Promise<unknown>>();
  private closeJob?: Promise<void>;
  private readonly owner: RecordsOwner;

  constructor(
    private readonly input: RecordReadModelManagerInput,
    owner: RecordsOwner,
    private readonly space: SpaceHandle,
  ) {
    this.owner = boundRecordModelOwner(owner);
    this.signal = this.lifetime.signal;
    this.engine = new ReadModelEngine({
      store: space.store,
      owner: owner.ownerId,
      valueRoot: input.valueRoot?.(this.owner, space),
      observe: () => input.observe(this.owner, space),
      checkInputs: (revision) => this.checkRevision(revision),
    });
    this.preparations = new RecordModelPreparations({
      manager: input,
      owner: this.owner,
      engine: this.engine,
      schema: () => space.store.schema,
      signal: this.signal,
      clock: () => ({ ...ReadModelEngine.sourceClock(space.store) }),
      checkRevision: (revision) => this.checkRevision(revision),
      track: (job) => this.track(job),
    });
  }

  check(owner: RecordsOwner, signal?: AbortSignal) {
    this.input.assertOwner(owner);
    this.signal.throwIfAborted();
    owner.signal?.throwIfAborted();
    signal?.throwIfAborted();
  }

  private scope(owner: RecordsOwner, signal?: AbortSignal) {
    this.check(owner, signal);
    return AbortSignal.any([this.signal, owner.signal, signal].filter((value): value is AbortSignal => !!value));
  }

  track<T>(job: Promise<T>) {
    this.jobs.add(job);
    void job.then(
      () => this.jobs.delete(job),
      () => this.jobs.delete(job),
    );
    return job;
  }

  ownResource(close: () => Promise<void>) {
    this.check(this.owner);
    const dispose = async () => {
      try {
        await close();
      } finally {
        this.space.disposers.delete(dispose);
      }
    };
    this.space.disposers.add(dispose);
    return () => this.space.disposers.delete(dispose);
  }

  private checkRevision(revision: JsonObject) {
    checkRecordModelRevision(this.input, this.owner, revision, (sources) =>
      checkRecordModelSources(this.owner, { ...ReadModelEngine.sourceClock(this.space.store) }, sources),
    );
  }

  initialize(snapshot: RecordModelDeclarationSnapshot) {
    this.prepareCatalog(snapshot).publish();
  }

  prepareCatalog(snapshot: RecordModelDeclarationSnapshot) {
    this.checkRevision({ runtime: snapshot.revision, inputs: {} });
    for (const bundle of snapshot.bundles) recordModelSourceLayouts(snapshot, bundle);
    const bundles = snapshot.bundles.map((bundle) =>
      qualifyRecordModelDeclaration(this.owner, this.space.store.schema, bundle),
    );
    for (const bundle of bundles) this.engine.validateDefinition(bundle);
    return this.engine.prepareCatalog(bundles);
  }

  installationCandidate(owner: RecordsOwner, id: RecordModelBinding) {
    this.assertPrepared(owner, id);
    return {
      ...this.engine.installationCandidate(this.binding(id).current.core.binding),
      check: () => this.assertPrepared(owner, id),
    };
  }

  reconcileDeclaration(owner: RecordsOwner, snapshot: RecordModelDeclarationSnapshot) {
    this.check(owner);
    checkAdmittedRecordModelRevision(this.input, this.owner, snapshot.revision);
    this.initialize(snapshot);
    return this.engine.reconcileCatalog(() => {
      this.check(owner);
      checkAdmittedRecordModelRevision(this.input, this.owner, snapshot.revision);
    });
  }

  async prepare(
    owner: RecordsOwner,
    input: Parameters<RecordReadModels["prepare"]>[0],
    signal?: AbortSignal,
    capture?: () => Promise<RecordModelDeclarationSnapshot>,
  ) {
    const active = this.scope(owner, signal);
    // An owner can retain handles across calls. Check again after async preparation
    // so racing requests cannot both claim the last slot.
    const checkCapacity = () => {
      if (!capture && owner.ownerId !== "core" && this.bindings.size >= 32) throw recordsBusy();
    };
    checkCapacity();
    const request = structuredClone(input);
    const captured = await (capture ? capture() : this.input.declarations.capture(this.owner, active));
    let declaration: RecordModelDeclarationSnapshot;
    try {
      declaration = ownRecordModelDeclarations(captured);
    } catch (error) {
      await captured.close();
      throw error;
    }
    let current: Prepared | undefined;
    let transferred = false;
    try {
      this.check(owner, active);
      if (!capture) this.initialize(declaration);
      const definitions = structuredClone(declaration.bundles);
      const definition = definitions.find((bundle) => bundle.id === request.bundle);
      if (!definition) throw recordModelError("model_input_invalid", "Undeclared read-model bundle");
      current = await this.preparations.prepare(
        definition,
        declaration,
        request.parameters ?? {},
        request.at,
        active,
        !capture,
      );
      checkCapacity();
      const id = randomUUID() as RecordModelBinding;
      const binding: Binding = {
        id,
        definition,
        declaration,
        parameters: request.parameters ?? {},
        current,
        refs: 1,
        lifetime: new AbortController(),
        admit: !capture,
        consumer: true,
        detach: () => {},
      };
      this.bindings.set(id, binding);
      transferred = true;
      const abort = () => {
        void this.closeBinding(binding).catch(() => {});
      };
      active.addEventListener("abort", abort, { once: true });
      binding.detach = () => active.removeEventListener("abort", abort);
      if (active.aborted) {
        await this.closeBinding(binding);
        active.throwIfAborted();
      }
      return { binding: id, fingerprint: current.core.fingerprint, close: () => this.closeBinding(binding) };
    } catch (error) {
      if (transferred) throw error;
      const cleanup = await Promise.allSettled([current?.core.close(), current?.inputs.close(), declaration.close()]);
      const failures = cleanup.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (failures.length) throw new AggregateError([error, ...failures], "Model binding and cleanup failed");
      throw error;
    }
  }

  private binding(id: RecordModelBinding) {
    const binding = this.bindings.get(id);
    if (!binding?.consumer || binding.closing) throw recordModelError("model_closed");
    return binding;
  }

  private async release(binding: Binding) {
    if (binding.closing) return binding.closing;
    if (--binding.refs) return;
    binding.closing = (async () => {
      binding.detach();
      binding.lifetime.abort(recordModelError("model_closed"));
      await binding.refresh?.catch(() => {});
      const results = await Promise.allSettled([
        binding.current.core.close(),
        binding.current.inputs.close(),
        binding.declaration.close(),
      ]);
      const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (failures.length) throw new AggregateError(failures, "Model binding cleanup failed");
      this.bindings.delete(binding.id);
    })();
    return binding.closing;
  }

  private closeBinding(binding: Binding) {
    if (!binding.consumer) return binding.closing ?? Promise.resolve();
    binding.consumer = false;
    return this.release(binding);
  }

  private async selected(
    owner: RecordsOwner,
    binding: Binding,
    input: Omit<Parameters<RecordReadModels["select"]>[0], "binding">,
    signal?: AbortSignal,
  ) {
    const active = this.scope(owner, signal);
    if (!input.at) await this.preparations.refresh(binding, active);
    this.check(owner, active);
    return this.engine.select(
      { ...input, binding: binding.current.core.binding },
      { signal: active, inputs: binding.current.revision },
    );
  }

  async select(owner: RecordsOwner, input: Parameters<RecordReadModels["select"]>[0], signal?: AbortSignal) {
    const result = await this.selected(owner, this.binding(input.binding), input, signal);
    if (result.observed === undefined)
      throw recordModelError("model_source_changed", "Commit observation is unavailable");
    return {
      ...result,
      selection: result.selection as RecordModelSelection,
      at: result.at as RecordModelReadAt,
      observed: result.observed,
    };
  }

  async project(owner: RecordsOwner, input: Parameters<RecordReadModels["project"]>[0], signal?: AbortSignal) {
    const result = await this.engine.project(structuredClone(input), { signal: this.scope(owner, signal) });
    if (result.observed === undefined)
      throw recordModelError("model_source_changed", "Commit observation is unavailable");
    const { after, ...window } = result;
    return {
      ...window,
      rows: result.rows.map((row) => ({ ...row, id: localId(this.owner.ownerId, row.id) })),
      at: result.at as RecordModelReadAt,
      observed: result.observed,
      ...(after ? { after: after as RecordModelCursor } : {}),
    };
  }

  async summarize(owner: RecordsOwner, input: Parameters<RecordReadModels["summarize"]>[0], signal?: AbortSignal) {
    const result = await this.engine.summarize(structuredClone(input), { signal: this.scope(owner, signal) });
    if (result.observed === undefined)
      throw recordModelError("model_source_changed", "Commit observation is unavailable");
    return { ...result, at: result.at as RecordModelReadAt, observed: result.observed };
  }

  validate(owner: RecordsOwner, at: RecordModelReadAt, signal?: AbortSignal) {
    return this.engine.validate({ at }, { signal: this.scope(owner, signal) });
  }

  assertPrepared(owner: RecordsOwner, id: RecordModelBinding) {
    this.check(owner);
    const binding = this.binding(id);
    this.checkRevision(binding.current.revision);
    this.engine.assertPrepared(binding.current.core.binding);
  }

  borrow(owner: RecordsOwner, id: RecordModelBinding) {
    this.check(owner);
    const binding = this.binding(id);
    binding.refs++;
    let closed = false;
    return {
      definition: binding.definition,
      context: binding.current.context,
      select: (input: Omit<Parameters<RecordReadModels["select"]>[0], "binding">, signal?: AbortSignal) => {
        if (closed) throw recordModelError("model_closed");
        return this.selected(owner, binding, input, signal);
      },
      close: () => {
        if (closed) return Promise.resolve();
        closed = true;
        return this.release(binding);
      },
    };
  }

  assertRead(owner: RecordsOwner, at: string, signal?: AbortSignal) {
    this.check(owner, signal);
    this.engine.assertRead(at);
  }

  close() {
    if (this.closeJob) return this.closeJob;
    this.lifetime.abort(recordModelError("model_closed"));
    this.closeJob = (async () => {
      await Promise.allSettled([...this.jobs]);
      const cleanup = await Promise.allSettled(
        [...this.bindings.values()].map((binding) => {
          binding.consumer = false;
          binding.refs = 1;
          return this.release(binding);
        }),
      );
      await this.engine.close();
      const failures = cleanup.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (failures.length) throw new AggregateError(failures, "Model controller cleanup failed");
    })();
    return this.closeJob;
  }
}
