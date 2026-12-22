import type { JsonObject } from "../core/types";
import { visibleJson } from "../store/document-storage";
import type { Store } from "../store/store";
import { waitForModel } from "./bindings";
import { recoverComparison } from "./comparison-repair";
import { ComparisonState, DictionaryUnavailable } from "./comparison-state";
import { ComparisonTree } from "./comparison-tree";
import { ReadModelError } from "./errors";
import { ModelFileBuilder } from "./file-builder";
import { ModelMembership } from "./membership-builder";
import {
  makeProfileSpec,
  needsModelProfile,
  type ProfileSpec,
  type ProfileWitness,
  profileModel,
} from "./profile-layout";
import { ProfileState } from "./profile-state";
import { registerModelStorage, registerRelationIndexes } from "./registration";
import { modelRelationWitness, projectModelSource, validateRelationWitness } from "./relation-project";
import { modelRangesEmpty } from "./relation-ranges";
import type { ModelStatements } from "./statements";
import type { CompiledBundle, CompiledModel, ModelPlan, ModelSummaryDefinition } from "./types";
import type { ModelValueStore } from "./value-store";

interface Runtime {
  model: CompiledModel;
  plan: ModelPlan;
  spec: ProfileSpec;
}
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Private per-Store/owner profile coordinator. A caller signal cancels its wait, not another binding's job. */
export class ModelProfiles {
  readonly state: ProfileState;
  readonly dictionary: ComparisonState;
  readonly tree: ComparisonTree;
  readonly membership: ModelMembership;
  private readonly runtime = new Map<string, Runtime>();
  private readonly jobs = new Map<string, { promise: Promise<ProfileWitness>; abort: AbortController }>();
  private readonly active = new Map<string, number>();
  private readonly building = new Set<string>();
  private readonly interrupt = new AbortController();
  private closeJob?: Promise<void>;

  constructor(
    private readonly store: Store,
    private readonly statements: ModelStatements,
    owner: string,
    private readonly values: ModelValueStore,
    private readonly retireModel: (model: string) => boolean,
  ) {
    this.state = new ProfileState(store, statements, owner);
    this.dictionary = new ComparisonState(store, statements, owner, values);
    this.tree = new ComparisonTree(this.dictionary);
    this.membership = new ModelMembership(store, statements);
  }
  private check(signal?: AbortSignal) {
    this.interrupt.signal.throwIfAborted();
    signal?.throwIfAborted();
  }

  rooted(model: string) {
    return this.state.rooted(model, (this.active.get(model) ?? 0) > 0 || this.building.has(model));
  }
  isProfile(model: string) {
    return this.state.present() && !!this.statements.get("SELECT 1 FROM rm_profile_models WHERE model=?").get(model);
  }
  releaseContext(context: string) {
    const draining: Promise<ProfileWitness>[] = [];
    if (!this.state.present()) return draining;
    this.state.release(context);
    for (const [logical, job] of this.jobs) {
      if (!this.statements.get("SELECT 1 FROM rm_profile_roots WHERE logical=? LIMIT 1").get(logical)) {
        job.abort.abort();
        draining.push(job.promise);
      }
    }
    return draining;
  }
  async drainContext(context: string) {
    const jobs = this.store.readModelPlan(() => this.releaseContext(context));
    await Promise.allSettled(jobs);
  }
  removeItem(model: string, item: string) {
    if (this.isProfile(model)) this.state.removeItem(this.tree, model, item);
    this.membership.state.remove(model, item);
  }
  removed(model: string) {
    this.membership.state.drop(model);
    if (!this.state.present()) return;
    const row = this.statements.get("SELECT logical FROM rm_profile_models WHERE model=?").get(model) as {
      logical: string;
    } | null;
    this.statements.get("DELETE FROM rm_profile_model_generations WHERE model=?").run(model);
    this.statements.get("DELETE FROM rm_profile_models WHERE model=?").run(model);
    this.statements.get("UPDATE rm_profiles SET model=NULL WHERE model=?").run(model);
    this.statements.get("UPDATE rm_profiles SET building=NULL WHERE building=?").run(model);
    this.runtime.delete(model);
    if (
      row &&
      !this.statements.get("SELECT 1 FROM rm_profile_models WHERE logical=? LIMIT 1").get(row.logical) &&
      !this.statements.get("SELECT 1 FROM rm_profile_roots WHERE logical=? LIMIT 1").get(row.logical)
    ) {
      this.statements.get("DELETE FROM rm_profile_dictionaries WHERE logical=?").run(row.logical);
      this.statements.get("DELETE FROM rm_profiles WHERE logical=?").run(row.logical);
    }
  }

  retireAttempts(model: string) {
    return this.membership.retire(model) || (this.isProfile(model) && this.state.recoverAttempts(this.tree, model) > 0);
  }

  async collect(check: () => void) {
    if (!this.state.present()) return;
    let after = "";
    for (;;) {
      check();
      const models = this.state.models(after);
      if (!models.length) break;
      for (const { model } of models) {
        while (!this.rooted(model)) {
          check();
          if (this.retireModel(model)) break;
          await turn();
        }
        after = model;
      }
      await turn();
    }
    after = "";
    for (;;) {
      check();
      const empty = this.state.empty(after);
      if (!empty.length) break;
      this.store.readModelPlan(() => {
        check();
        for (const { logical } of empty) this.state.discardEmpty(logical);
      });
      after = empty.at(-1)!.logical;
      await turn();
    }
    await this.dictionary.collect(check);
  }

  validate(witness: ProfileWitness) {
    this.check();
    const head = this.statements
      .get("SELECT model FROM rm_profiles WHERE logical=? AND owner=?")
      .get(witness.logical, this.state.owner) as { model: string | null } | null;
    const state = this.statements.get("SELECT ready,stamp FROM rm_models WHERE id=?").get(witness.model) as {
      ready: number;
      stamp: number;
    } | null;
    if (head?.model !== witness.model || !state?.ready || state.stamp !== witness.stamp)
      throw new ReadModelError("model_read_stale");
    for (const dictionary of witness.dictionaries) {
      const current = this.dictionary.head(dictionary.key);
      if (!current?.available || current.gen !== dictionary.gen || current.health !== dictionary.health)
        throw new ReadModelError("model_read_stale");
    }
  }

  read(witness: ProfileWitness) {
    this.validate(witness);
    const runtime = this.runtime.get(witness.model);
    if (!runtime) throw new ReadModelError("model_read_stale");
    return runtime;
  }

  hold(witness?: ProfileWitness) {
    if (!witness) return () => {};
    this.validate(witness);
    this.active.set(witness.model, (this.active.get(witness.model) ?? 0) + 1);
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      const count = this.active.get(witness.model) ?? 0;
      if (count > 1) this.active.set(witness.model, count - 1);
      else this.active.delete(witness.model);
    };
  }

  async ensure(
    bundle: CompiledBundle,
    plan: ModelPlan,
    fields: readonly string[],
    signal?: AbortSignal,
    summary?: ModelSummaryDefinition,
    args?: JsonObject,
  ) {
    this.check(signal);
    const base = bundle.models[plan.model];
    if (args && modelRangesEmpty(plan.where, args)) return { model: base, plan, witness: undefined };
    if (!needsModelProfile(base, plan, fields)) return { model: base, plan, witness: undefined };
    const spec = makeProfileSpec(bundle, base, plan, fields, summary);
    this.state.own(bundle.id, spec.logical);
    if (spec.members.length) this.membership.state.initialize();
    let job = this.jobs.get(spec.logical);
    if (job?.abort.signal.aborted) {
      await waitForModel(
        job.promise.catch(() => {}),
        signal,
      );
      this.check(signal);
      job = this.jobs.get(spec.logical);
    }
    if (!job) {
      const abort = new AbortController();
      const active = AbortSignal.any([this.interrupt.signal, abort.signal]);
      const promise = this.build(bundle, spec, active).finally(() => this.jobs.delete(spec.logical));
      job = { promise, abort };
      this.jobs.set(spec.logical, job);
    }
    const witness = await waitForModel(job.promise, signal);
    this.check(signal);
    return { ...this.read(witness), witness };
  }

  private register(bundle: CompiledBundle, spec: ProfileSpec, generations: string[]) {
    const model = profileModel(spec, generations);
    this.runtime.set(model.id, { model, plan: spec.plan, spec });
    this.store.readModelPlan(() => {
      this.statements.get("UPDATE rm_profiles SET building=? WHERE logical=?").run(model.id, spec.logical);
      this.statements
        .get("INSERT OR IGNORE INTO rm_profile_models VALUES(?,?,?)")
        .run(model.id, spec.logical, JSON.stringify({ dictionaries: generations }));
      for (const column of spec.columns)
        this.statements
          .get("INSERT OR IGNORE INTO rm_profile_dictionaries VALUES(?,?)")
          .run(spec.logical, column.dictionary);
      for (const gen of generations)
        this.statements.get("INSERT OR IGNORE INTO rm_profile_model_generations VALUES(?,?)").run(model.id, gen);
      const definition = {
        ...bundle.definition,
        models: { [model.name]: model.definition },
        plans: { profile: spec.plan },
      };
      registerModelStorage(
        this.store,
        this.statements,
        { ...bundle, definition, models: { [model.name]: model } },
        model,
      );
      registerRelationIndexes(this.statements, [model], [spec.plan]);
      this.membership.state.register(model, spec.plan);
    });
    return model;
  }

  private async generations(spec: ProfileSpec, signal: AbortSignal) {
    const generations: string[] = [];
    for (const column of spec.columns) {
      const head = this.dictionary.ensure(column.dictionary);
      if (!head.available) await recoverComparison(this, column.dictionary, signal);
      const current = this.dictionary.head(column.dictionary)!;
      generations.push(current.available ? current.gen : this.dictionary.replacement(column.dictionary));
    }
    return generations;
  }

  private async prepareLayout(model: CompiledModel, spec: ProfileSpec, generations: string[], signal: AbortSignal) {
    if (spec.columns.length) {
      for (;;) {
        const count = this.store.readModelPlan(() => this.state.recoverAttempts(this.tree, model.id));
        if (count < 500) break;
        await turn();
      }
    }
    const builder = new ModelFileBuilder(
      this.store,
      this.statements,
      this.values,
      this.membership.hooks(this.state.hooks(this.tree, spec, generations)),
    );
    for (;;) {
      this.check(signal);
      if (await builder.step(model, signal)) return;
      await turn();
    }
  }

  private publishLayout(model: CompiledModel, spec: ProfileSpec, generations: string[], signal: AbortSignal) {
    return this.store.readModelPlan(() => {
      this.check(signal);
      const state = this.statements.get("SELECT ready,stamp FROM rm_models WHERE id=?").get(model.id) as {
        ready: number;
        stamp: number;
      };
      if (!state.ready) throw new ReadModelError("model_not_ready");
      const dictionaries = spec.columns.map((column, index) => {
        this.dictionary.activate(column.dictionary, generations[index]);
        const head = this.dictionary.head(column.dictionary)!;
        return { key: head.key, gen: head.gen, health: head.health };
      });
      const witness = { logical: spec.logical, model: model.id, stamp: state.stamp, dictionaries };
      this.state.publish(witness);
      return witness;
    });
  }

  private async build(bundle: CompiledBundle, spec: ProfileSpec, signal: AbortSignal): Promise<ProfileWitness> {
    for (;;) {
      this.check(signal);
      const generations = await this.generations(spec, signal);
      const model = this.register(bundle, spec, generations);
      this.building.add(model.id);
      try {
        await this.prepareLayout(model, spec, generations, signal);
        const witness = this.publishLayout(model, spec, generations, signal);
        await this.store.durable();
        this.validate(witness);
        return witness;
      } catch (error) {
        if (!(error instanceof DictionaryUnavailable)) throw error;
        await recoverComparison(this, error.key, signal);
      } finally {
        this.building.delete(model.id);
      }
    }
  }

  /** A verified current row is an exact-byte repair source only; an equivalent class value is insufficient. */
  currentString(model: string, item: string, field: string) {
    const runtime = this.runtime.get(model);
    if (!runtime) return undefined;
    const row = this.statements.get(`SELECT kind,${visibleJson} AS val,vdel FROM items WHERE id=?`).get(item) as {
      kind: string;
      val: string;
      vdel: number;
    } | null;
    if (!row || row.vdel || !runtime.model.definition.kinds.includes(row.kind)) return undefined;
    const related = modelRelationWitness(runtime.model, this.statements);
    const current = projectModelSource(runtime.model, { ...row, id: item }, this.statements)[field];
    return typeof current === "string"
      ? { value: current, source: row.val, check: () => validateRelationWitness(related, this.statements) }
      : undefined;
  }

  close() {
    if (this.closeJob) return this.closeJob;
    this.interrupt.abort();
    this.closeJob = (async () => {
      await Promise.allSettled([...this.jobs.values()].map((job) => job.promise));
      this.runtime.clear();
      this.active.clear();
    })();
    return this.closeJob;
  }
}
