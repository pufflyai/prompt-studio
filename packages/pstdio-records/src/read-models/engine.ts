import type { JsonObject } from "../core/types";
import type { Store } from "../store/store";
import { ModelBindings, type ModelContext, waitForModel } from "./bindings";
import { ModelCatalog } from "./catalog";
import { compileModelBundle } from "./compiler";
import {
  type ModelCursorDescription as Cursor,
  projectEngineSelection,
  type ModelSelectedDescription as Selection,
} from "./engine-projection";
import { selectEnginePlan } from "./engine-select";
import { summarizeEngineSelection } from "./engine-summary";
import { ReadModelError } from "./errors";
import { ownReadModelChange } from "./events";
import { installationCheck, type ModelInstallationScope } from "./installations";
import type { ModelProjectRequest } from "./projection";
import { ModelQuery } from "./query";
import { ModelSelectionLinks } from "./relation-selection";
import { ModelStorage } from "./storage";
import { type ReadModelClock, readModelClock, validateReadModelClock } from "./storage-state";
import { ModelSummary } from "./summary";
import { ModelTokens } from "./tokens";
import type { ModelBundle, ModelReadVersion } from "./types";
import { modelHash } from "./values";

/** One controller per Store/owner; host lifetime closes it before closing that Store. */
export class ReadModelEngine {
  /** Existing admitted handles only; this does not create a controller, namespace or file. */
  static sourceClock(store: Store): Readonly<ReadModelClock> {
    return Object.freeze({ ...readModelClock(store.idx.db) });
  }

  /** Private host coordinator: one already-open common Store, with exact source guards supplied by its owner. */
  static beginInstallation(
    scopes: readonly (ModelInstallationScope & { engine: ReadModelEngine })[],
    options: { check(): void; checkAdmitted(): void; signal?: AbortSignal },
  ) {
    const first = scopes[0]?.engine;
    if (!first || scopes.some(({ engine }) => engine.input.store !== first.input.store))
      throw new ReadModelError("model_input_invalid", "An installation requires one common Store");
    for (const scope of scopes)
      if (scope.owner !== scope.engine.input.owner) throw new ReadModelError("model_input_invalid");
    const check = () => {
      for (const { engine } of scopes) engine.check(options.signal);
      installationCheck(options.check);
    };
    return first.storage.installations.begin(scopes, check, () => {
      check();
      installationCheck(options.checkAdmitted);
    });
  }

  readonly storage: ModelStorage;
  readonly query: ModelQuery;
  private readonly summaries: ModelSummary;
  private readonly tokens = new ModelTokens();
  private readonly listeners = new Set<() => void>();
  private readonly bindings: ModelBindings;
  private readonly catalog: ModelCatalog;
  private readonly related: ModelSelectionLinks;

  constructor(
    private readonly input: {
      store: Store;
      owner: string;
      /** Omitted means unavailable, rather than an admitted empty catalog. */
      bundles?: readonly ModelBundle[];
      /** Absolute root supplied by the already-admitted Store owner; memory stores have no implicit root. */
      valueRoot?: string;
      /** Existing host commit observation, captured synchronously at the checked read point. */
      observe?: () => string;
      /** Metadata-only validation of the host-owned, sealed input revision vector. */
      checkInputs?: (revision: JsonObject) => void;
    },
  ) {
    this.storage = new ModelStorage(input.store, input.owner, input.valueRoot);
    this.bindings = new ModelBindings(this.storage);
    this.related = new ModelSelectionLinks({
      tokens: this.tokens,
      storage: this.storage,
      selected: (token) => this.selected(token),
    });
    this.query = new ModelQuery(this.storage.statements, this.related.resolve);
    this.summaries = new ModelSummary(this.query);
    this.catalog = new ModelCatalog(input.bundles);
  }

  private check(signal?: AbortSignal) {
    this.bindings.check(signal);
  }

  setBundles(bundles: readonly ModelBundle[]) {
    this.check();
    this.catalog.prepare(bundles).publish();
  }

  prepareCatalog(bundles: readonly ModelBundle[]) {
    this.check();
    return this.catalog.prepare(bundles);
  }

  reconcileCatalog(check: () => void) {
    const declared = this.catalog.declared();
    if (!declared) throw new ReadModelError("model_source_changed", "The admitted catalog is unavailable");
    const current = this.catalog.guard();
    return this.bindings.reconcile(this.input.owner, declared, () => {
      this.check();
      current();
      installationCheck(check);
    });
  }

  assertPrepared(binding: string) {
    this.check();
    this.stamp(this.context(binding));
  }

  installationCandidate(binding: string) {
    const context = this.context(binding);
    return {
      owner: this.input.owner,
      bundle: context.bundle.definition.id,
      context: context.bundle.id,
      check: () => this.assertPrepared(binding),
    };
  }

  validateDefinition(definition: unknown) {
    this.check();
    const compiled = compileModelBundle(this.input.owner, definition, {}, { validateOnly: true });
    this.storage.assertProfiles(compiled);
    return compiled.definition;
  }

  assertRead(at: string) {
    this.check();
    const version = this.validateAt(at);
    const context = this.bindings.lookup(version.bundle);
    if (!context || context.closing) throw new ReadModelError("model_closed");
    this.validateAt(at, context);
  }

  sourceVersion() {
    this.check();
    return readModelClock(this.input.store.idx.db).generation;
  }

  onChange(listener: (error?: unknown) => void) {
    this.check();
    return ownReadModelChange(this.input.store.idx.db, this.listeners, listener);
  }

  private context(binding: string) {
    const lease = this.tokens.open<{ lease: string }>("binding", binding).lease;
    return this.bindings.get(lease);
  }

  private stamp(context: ModelContext, pinned = false) {
    return modelHash(
      Object.values(context.bundle.models).map((model) => {
        const state = this.storage.state(model);
        if (!state.ready)
          throw new ReadModelError(
            pinned ? "model_read_stale" : "model_not_ready",
            state.error ?? "Model is being prepared",
          );
        return [model.id, state.stamp];
      }),
    );
  }

  private version(context: ModelContext, inputs?: JsonObject, profiles?: ModelReadVersion["profiles"]) {
    return {
      clock: readModelClock(this.input.store.idx.db),
      bundle: context.bundle.id,
      stamp: this.stamp(context),
      ...(profiles?.length ? { profiles } : {}),
      ...(inputs ? { inputs } : {}),
    };
  }

  private validateAt(at: string, context?: ModelContext) {
    const version = this.tokens.open<ModelReadVersion>("at", at);
    if (version.inputs) {
      if (!this.input.checkInputs)
        throw new ReadModelError("model_source_changed", "Host input validation is unavailable");
      this.input.checkInputs(version.inputs);
    }
    validateReadModelClock(this.input.store.idx.db, version.clock);
    for (const profile of version.profiles ?? []) this.storage.profiles.validate(profile);
    if (context && (version.bundle !== context.bundle.id || version.stamp !== this.stamp(context, true)))
      throw new ReadModelError("model_read_stale");
    return version;
  }

  async prepare(
    input: { bundle: string; parameters?: JsonObject; at?: string },
    options: { signal?: AbortSignal } = {},
  ) {
    this.check(options.signal);
    if (input.at) this.validateAt(input.at);
    const definition = this.catalog.get(input.bundle);
    if (!definition) throw new ReadModelError("model_input_invalid", "Undeclared read-model bundle");
    return this.prepareRevision(definition, input, options);
  }

  /** Host runtime staging may retain an older immutable declaration while its replacement prepares. */
  async prepareRevision(
    definition: ModelBundle,
    input: { parameters?: JsonObject; at?: string },
    options: { signal?: AbortSignal; admit?: boolean } = {},
  ) {
    this.check(options.signal);
    if (input.at) this.validateAt(input.at);
    const compiled = compileModelBundle(this.input.owner, definition, input.parameters);
    this.storage.assertProfiles(compiled);
    const acquired = await this.bindings.acquire(
      compiled,
      new Set([...this.catalog.ids(), definition.id]),
      () => {
        if (input.at) this.validateAt(input.at);
      },
      options.signal,
      options.admit !== false,
    );
    const binding = this.tokens.seal("binding", { lease: acquired.lease });
    return { binding, fingerprint: compiled.fingerprint, close: acquired.close };
  }

  async select(
    input: { binding: string; plan: string; args?: JsonObject; at?: string },
    options: { signal?: AbortSignal; inputs?: JsonObject } = {},
  ) {
    this.check(options.signal);
    await this.input.store.durable();
    this.check(options.signal);
    const context = this.context(input.binding);
    if (input.at) this.validateAt(input.at, context);
    await waitForModel(this.bindings.ensure(context), options.signal);
    this.check(options.signal);
    this.context(input.binding);
    return selectEnginePlan({
      context,
      request: input,
      signal: options.signal,
      storage: this.storage,
      related: this.related,
      query: this.query,
      tokens: this.tokens,
      version: (profiles) => this.version(context, options.inputs, profiles),
      validate: (at) => this.validateAt(at, context),
      check: () => {
        this.check(options.signal);
        this.context(input.binding);
      },
      observe: () => this.input.observe?.(),
    });
  }

  private selected(selection: string, signal?: AbortSignal) {
    this.check(signal);
    const selected = this.tokens.open<Selection>("selection", selection);
    const context = this.context(selected.binding);
    this.validateAt(selected.at, context);
    if (selected.profile) this.storage.profiles.validate(selected.profile);
    const plan = context.bundle.definition.plans[selected.plan]!;
    this.related.check(context.bundle.models[plan.model], plan, selected.args);
    return { selected, context, plan, model: context.bundle.models[plan.model] };
  }

  /** Private host-only selected-ref lease; the public facade uses project and closes it at delivery. */
  async projectLeased(input: ModelProjectRequest, options: { signal?: AbortSignal } = {}) {
    this.check(options.signal);
    await this.input.store.durable();
    const { selected, context } = this.selected(input.selection, options.signal);
    return projectEngineSelection({
      selected,
      context,
      request: input,
      signal: options.signal,
      storage: this.storage,
      query: this.query,
      openCursor: (value) => this.tokens.open<Cursor>("cursor", value),
      sealCursor: (value) => this.tokens.seal("cursor", value),
      check: () => {
        this.check(options.signal);
        this.context(selected.binding);
        this.validateAt(selected.at, context);
        this.related.check(
          context.bundle.models[context.bundle.definition.plans[selected.plan].model],
          context.bundle.definition.plans[selected.plan],
          selected.args,
        );
      },
      observe: () => this.input.observe?.(),
    });
  }

  async project(input: ModelProjectRequest, options: { signal?: AbortSignal } = {}) {
    const leased = await this.projectLeased(input, options);
    try {
      return leased.page;
    } finally {
      leased.close();
    }
  }

  async collectValues() {
    this.check();
    await this.storage.profiles.collect(() => this.check());
    return this.storage.values.collect(() => this.check());
  }

  async summarize(input: { selection: string; summary: string }, options: { signal?: AbortSignal } = {}) {
    this.check(options.signal);
    await this.input.store.durable();
    const { selected, context } = this.selected(input.selection, options.signal);
    return summarizeEngineSelection({
      selected,
      context,
      name: input.summary,
      signal: options.signal,
      storage: this.storage,
      summaries: this.summaries,
      check: () => {
        this.check(options.signal);
        this.context(selected.binding);
        this.validateAt(selected.at, context);
        this.related.check(
          context.bundle.models[context.bundle.definition.plans[selected.plan].model],
          context.bundle.definition.plans[selected.plan],
          selected.args,
        );
      },
      observe: () => this.input.observe?.(),
    });
  }

  async validate(input: { at: string }, options: { signal?: AbortSignal } = {}) {
    this.check(options.signal);
    await this.input.store.durable();
    this.check(options.signal);
    this.assertRead(input.at);
  }

  close() {
    for (const stop of this.listeners) stop();
    return this.bindings.close(this.input.owner, this.catalog.declared());
  }
}
