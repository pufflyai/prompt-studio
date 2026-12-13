import { randomUUID } from "node:crypto";
import type { JsonObject } from "../core/types";
import type { Store } from "../store/store";
import { DictionaryUnavailable } from "./comparison-state";
import type { ComparisonTree } from "./comparison-tree";
import type { ModelPreparationHooks } from "./file-builder";
import type { ProfileSpec, ProfileWitness } from "./profile-layout";
import type { ModelStatements } from "./statements";
import type { CompiledModel } from "./types";
import type { ModelPreparedValues } from "./value-store";

/** Logical context roots and physical attempts are metadata, distinct from opaque cursor possession. */
export class ProfileState {
  private initialized = false;
  constructor(
    readonly store: Store,
    readonly statements: ModelStatements,
    readonly owner: string,
  ) {}

  present() {
    return !!this.store.idx.db.query("SELECT 1 FROM sqlite_schema WHERE name='rm_profiles'").get();
  }
  initialize() {
    if (this.initialized) return;
    this.store.readModelPlan(() =>
      this.store.idx.db.exec(`
      CREATE TABLE IF NOT EXISTS rm_profiles (
        logical TEXT PRIMARY KEY,owner TEXT NOT NULL,model TEXT,building TEXT
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_profiles_owner ON rm_profiles(owner,logical);
      CREATE INDEX IF NOT EXISTS rm_profiles_empty ON rm_profiles(owner,logical) WHERE model IS NULL AND building IS NULL;
      CREATE TABLE IF NOT EXISTS rm_profile_roots (
        context TEXT NOT NULL,logical TEXT NOT NULL,PRIMARY KEY(context,logical)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_profile_logical_root ON rm_profile_roots(logical,context);
      CREATE TABLE IF NOT EXISTS rm_profile_models (
        model TEXT PRIMARY KEY,logical TEXT NOT NULL,witness TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_profile_logical_model ON rm_profile_models(logical,model);
      CREATE TABLE IF NOT EXISTS rm_profile_model_generations (
        model TEXT NOT NULL,gen TEXT NOT NULL,PRIMARY KEY(model,gen)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_profile_generation_model ON rm_profile_model_generations(gen,model);
      CREATE TABLE IF NOT EXISTS rm_profile_dictionaries (
        logical TEXT NOT NULL,key TEXT NOT NULL,PRIMARY KEY(logical,key)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_profile_dictionary_key ON rm_profile_dictionaries(key,logical);
      CREATE TABLE IF NOT EXISTS rm_profile_item_uses (
        model TEXT NOT NULL,item TEXT NOT NULL,use_id TEXT NOT NULL,
        PRIMARY KEY(model,item,use_id)
      ) WITHOUT ROWID;
      CREATE UNIQUE INDEX IF NOT EXISTS rm_profile_use_id ON rm_profile_item_uses(use_id);
      CREATE TABLE IF NOT EXISTS rm_profile_attempts (
        operation TEXT PRIMARY KEY,model TEXT NOT NULL,item TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_profile_attempt_model ON rm_profile_attempts(model,operation);
    `),
    );
    this.initialized = true;
  }
  own(context: string, logical: string) {
    this.initialize();
    this.store.readModelPlan(() => {
      this.statements.get("INSERT OR IGNORE INTO rm_profiles VALUES(?,?,NULL,NULL)").run(logical, this.owner);
      this.statements.get("INSERT OR IGNORE INTO rm_profile_roots VALUES(?,?)").run(context, logical);
    });
  }
  release(context: string) {
    if (this.present()) this.statements.get("DELETE FROM rm_profile_roots WHERE context=?").run(context);
  }
  models(after = "") {
    if (!this.present()) return [];
    return this.statements
      .get(`SELECT id AS model FROM rm_models WHERE owner=? AND id>?
      AND EXISTS(SELECT 1 FROM rm_profile_models p WHERE p.model=rm_models.id) ORDER BY id LIMIT 500`)
      .all(this.owner, after) as { model: string }[];
  }

  empty(after: string) {
    return this.statements
      .get(`SELECT logical FROM rm_profiles WHERE owner=? AND logical>?
      AND model IS NULL AND building IS NULL ORDER BY logical LIMIT 500`)
      .all(this.owner, after) as { logical: string }[];
  }

  discardEmpty(logical: string) {
    this.statements
      .get(`DELETE FROM rm_profiles WHERE owner=? AND logical=? AND model IS NULL AND building IS NULL
      AND NOT EXISTS(SELECT 1 FROM rm_profile_models m WHERE m.logical=rm_profiles.logical)
      AND NOT EXISTS(SELECT 1 FROM rm_profile_roots r WHERE r.logical=rm_profiles.logical)`)
      .run(this.owner, logical);
  }

  rooted(model: string, active: boolean) {
    if (!this.present()) return false;
    const row = this.statements
      .get(`SELECT p.logical,p.model,p.building FROM rm_profile_models m
      JOIN rm_profiles p ON p.logical=m.logical WHERE m.model=?`)
      .get(model) as { logical: string; model: string | null; building: string | null } | null;
    if (!row) return false;
    if (active) return true;
    const usesDictionary = this.statements
      .get("SELECT 1 FROM rm_profile_model_generations WHERE model=? LIMIT 1")
      .get(model);
    const obsolete =
      usesDictionary &&
      this.statements
        .get(`SELECT 1 FROM rm_profile_model_generations m
      JOIN rm_dictionary_generations g ON g.gen=m.gen JOIN rm_dictionaries h ON h.key=g.key
      WHERE m.model=? AND m.gen<>h.gen AND (?=0 OR m.gen<>coalesce(h.pending,'')) LIMIT 1`)
        .get(model, Number(row.building === model));
    if (
      (row.model === model || row.building === model) &&
      !obsolete &&
      this.statements.get("SELECT 1 FROM rm_profile_roots WHERE logical=? LIMIT 1").get(row.logical)
    )
      return true;
    return !!this.statements
      .get(`SELECT 1 FROM rm_profile_roots r JOIN rm_installations i
      ON i.owner=? AND i.previous_context=r.context WHERE r.logical=?
      UNION ALL SELECT 1 FROM rm_profile_roots r JOIN rm_installations i
      ON i.owner=? AND i.candidate_context=r.context WHERE r.logical=? LIMIT 1`)
      .get(this.owner, row.logical, this.owner, row.logical);
  }

  removeItem(tree: ComparisonTree, model: string, item: string) {
    const uses = this.statements
      .get("SELECT use_id FROM rm_profile_item_uses WHERE model=? AND item=?")
      .all(model, item) as { use_id: string }[];
    for (const use of uses) tree.release(use.use_id);
    this.statements.get("DELETE FROM rm_profile_item_uses WHERE model=? AND item=?").run(model, item);
  }
  private abandon(tree: ComparisonTree, operation: string) {
    const uses = this.statements
      .get(`SELECT use_id FROM rm_dictionary_uses WHERE attempt=?
      AND NOT EXISTS(SELECT 1 FROM rm_profile_item_uses p WHERE p.use_id=rm_dictionary_uses.use_id)`)
      .all(operation) as { use_id: string }[];
    for (const use of uses) tree.release(use.use_id);
    this.statements.get("DELETE FROM rm_profile_attempts WHERE operation=?").run(operation);
  }
  recoverAttempts(tree: ComparisonTree, model: string) {
    const rows = this.statements
      .get("SELECT operation FROM rm_profile_attempts WHERE model=? ORDER BY operation LIMIT 500")
      .all(model) as { operation: string }[];
    for (const row of rows) this.abandon(tree, row.operation);
    return rows.length;
  }

  hooks(tree: ComparisonTree, spec: ProfileSpec, generations: readonly string[]): ModelPreparationHooks {
    return {
      remove: (model, item) => this.removeItem(tree, model.id, item),
      prepare: async (
        model: CompiledModel,
        item: string,
        fields: JsonObject,
        values: ModelPreparedValues,
        signal: AbortSignal,
      ) => {
        if (!spec.columns.length) return { publish() {}, close() {} };
        const operation = randomUUID();
        this.store.readModelPlan(() =>
          this.statements.get("INSERT INTO rm_profile_attempts VALUES(?,?,?)").run(operation, model.id, item),
        );
        const reserved: { use: string; slot: string; gen: string }[] = [];
        const health = spec.columns.map((column) => tree.state.head(column.dictionary)!.health);
        const close = () => this.store.readModelPlan(() => this.abandon(tree, operation));
        try {
          for (const [index, column] of spec.columns.entries()) {
            signal.throwIfAborted();
            const value = fields[column.value];
            if (typeof value !== "string") continue;
            const prepared = values.get(column.value);
            if (!prepared) throw new Error("Comparison value was not prepared");
            const use = await tree.reserve(
              column.dictionary,
              generations[index],
              value,
              prepared.ref,
              column.locale,
              signal,
              operation,
            );
            fields[column.key] = use.slot;
            reserved.push(use);
          }
          return {
            publish: () => {
              for (const [index, column] of spec.columns.entries()) {
                const head = tree.state.head(column.dictionary)!;
                const gen = generations[index];
                if (head.health !== health[index] || ((head.gen !== gen || !head.available) && head.pending !== gen))
                  throw new DictionaryUnavailable(column.dictionary, gen);
              }
              this.removeItem(tree, model.id, item);
              for (const use of reserved)
                this.statements.get("INSERT INTO rm_profile_item_uses VALUES(?,?,?)").run(model.id, item, use.use);
              this.statements.get("DELETE FROM rm_profile_attempts WHERE operation=?").run(operation);
            },
            close,
          };
        } catch (error) {
          close();
          throw error;
        }
      },
    };
  }

  publish(witness: ProfileWitness) {
    this.statements
      .get("UPDATE rm_profiles SET model=?,building=NULL WHERE logical=?")
      .run(witness.model, witness.logical);
    this.statements
      .get("UPDATE rm_profile_models SET witness=? WHERE model=?")
      .run(JSON.stringify(witness), witness.model);
  }
}
