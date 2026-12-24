import type { RecordState } from "../core/types";
import { visibleJson } from "../store/document-storage";
import type { Store } from "../store/store";
import { ReadModelError } from "./errors";
import { ModelFileBuilder } from "./file-builder";
import { modelFileFields } from "./file-fields";
import { ModelInstallations } from "./installations";
import { ModelProfiles } from "./profiles";
import { ModelProjectionFailure } from "./projection-error";
import { registerModelStorage, registerRelationIndexes } from "./registration";
import { modelPairMaterializer, normalizeRelatedDirty } from "./relation-materializer";
import { modelSourceRead } from "./relation-project";
import { modelSourceBytes, writeModelSource } from "./relation-rows";
import { drainModelRelation, initializeModelRelations, modelRelatedPending, relatedIndex } from "./relation-state";
import { ModelRetirement } from "./retirement";
import { modelTable, modelValueSql } from "./sql";
import { ModelStatements } from "./statements";
import { registerReadModelMaterializer } from "./storage-state";
import type { CompiledBundle, CompiledModel } from "./types";
import { ModelValueStore } from "./value-store";

export { ModelProjectionFailure } from "./projection-error";

interface ModelState {
  ready: number;
  stamp: number;
  cursor: string;
  backfilled: number;
  error: string | null;
}
interface SourceRow {
  id: string;
  kind: string;
  val: string;
  vdel: number;
}
const BATCH_ROWS = 500;
const BATCH_BYTES = 4 * 1024 * 1024;

/** Only narrow current metadata is stored here; body/file profiles use their own immutable attempts. */
export class ModelStorage {
  readonly statements: ModelStatements;
  readonly retirement: ModelRetirement;
  readonly installations: ModelInstallations;
  readonly values: ModelValueStore;
  readonly profiles: ModelProfiles;
  private readonly fileBuilder: ModelFileBuilder;
  private readonly materializers = new Map<string, () => void>();
  constructor(
    private readonly store: Store,
    owner: string,
    valueRoot?: string,
  ) {
    this.statements = new ModelStatements(store.idx.db);
    initializeModelRelations(this.statements);
    this.values = new ModelValueStore(store, owner, valueRoot);
    this.installations = new ModelInstallations(store);
    this.profiles = new ModelProfiles(store, this.statements, owner, this.values, (model) =>
      this.retirement.step(model),
    );
    this.fileBuilder = new ModelFileBuilder(store, this.statements, this.values, this.profiles.membership.hooks());
    this.retirement = new ModelRetirement(store, this.statements, this.installations, this.values, this.profiles);
  }

  register(bundle: CompiledBundle) {
    for (const model of Object.values(bundle.models)) {
      if (modelFileFields(model).length) this.values.initialize();
      if (model.members?.length) this.profiles.membership.state.initialize();
    }
    this.store.readModelPlan(() => {
      for (const model of Object.values(bundle.models)) {
        registerModelStorage(this.store, this.statements, bundle, model);
        this.profiles.membership.state.register(model);
      }
      registerRelationIndexes(this.statements, Object.values(bundle.models), Object.values(bundle.definition.plans));
    });
    for (const model of Object.values(bundle.models)) {
      if (this.materializers.has(model.id)) continue;
      this.materializers.set(
        model.id,
        registerReadModelMaterializer(
          this.store.idx.db,
          model.id,
          model.paired?.size && !modelFileFields(model).length
            ? modelPairMaterializer(model, this.statements)
            : (record) => this.materialize(model, record),
        ),
      );
    }
  }

  indexRelatedKey(model: CompiledModel, field: string) {
    this.store.readModelPlan(() => relatedIndex(this.statements, model, [modelValueSql("h", field), "item"]));
  }

  state(model: CompiledModel) {
    const row = this.statements
      .get("SELECT ready,stamp,cursor,backfilled,error FROM rm_models WHERE id=?")
      .get(model.id) as ModelState | null;
    if (!row) throw new ReadModelError("model_source_changed");
    return row;
  }

  private put(model: CompiledModel, row: SourceRow) {
    writeModelSource(model, row, this.statements);
  }

  private materialize(model: CompiledModel, record: RecordState) {
    if (modelFileFields(model).length) return "deferred" as const;
    if (this.statements.get("SELECT 1 FROM rm_resets WHERE model=?").get(model.id)) return "deferred" as const;
    try {
      writeModelSource(
        model,
        { id: record.id, kind: record.kind, val: record.val, vdel: record.vdeleted ? 1 : 0 },
        this.statements,
      );
    } catch (error) {
      if (!(error instanceof ModelProjectionFailure)) throw error;
      this.statements
        .get("UPDATE rm_models SET ready=0,error=? WHERE id=?")
        .run(`Projection of ${record.id} failed`, model.id);
      return "failed" as const;
    }
    this.statements.get("DELETE FROM rm_dirty WHERE model=? AND item=?").run(model.id, record.id);
    this.statements
      .get(`UPDATE rm_models SET error=NULL,stamp=stamp+1,
      ready=CASE WHEN backfilled=1 AND NOT EXISTS(SELECT 1 FROM rm_dirty WHERE model=?) THEN 1 ELSE 0 END WHERE id=?`)
      .run(model.id, model.id);
    return "applied" as const;
  }

  private retireReset(model: CompiledModel) {
    const reset = this.statements.get("SELECT version FROM rm_resets WHERE model=?").get(model.id) as {
      version: number;
    } | null;
    if (!reset) return false;
    const rows = this.statements
      .get(`SELECT item FROM ${modelTable(model.id)} ORDER BY item LIMIT ?`)
      .all(BATCH_ROWS) as { item: string }[];
    for (const row of rows) this.statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(row.item);
    if (!rows.length) {
      this.statements.get("UPDATE rm_models SET cursor='',backfilled=0,error=NULL WHERE id=?").run(model.id);
      this.statements.get("DELETE FROM rm_resets WHERE model=? AND version=?").run(model.id, reset.version);
    }
    return true;
  }

  private backfill(model: CompiledModel, state: ModelState) {
    const cursor = state.cursor
      ? (JSON.parse(state.cursor) as { kind: number; after: string })
      : { kind: 0, after: "" };
    const kinds = [...new Set(model.definition.kinds)].sort();
    const kind = kinds[cursor.kind];
    if (!kind) {
      this.statements.get("UPDATE rm_models SET backfilled=1 WHERE id=?").run(model.id);
      return;
    }
    let rows = 0;
    let bytes = 0;
    for (const source of this.statements
      .get(`SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE kind=? AND vdel=0 AND id>? ORDER BY id LIMIT ?`)
      .iterate(kind, cursor.after, BATCH_ROWS) as Iterable<SourceRow>) {
      const size = modelSourceBytes(model, source, this.statements);
      if (rows && bytes + size > BATCH_BYTES) break;
      this.put(model, source);
      cursor.after = source.id;
      rows++;
      bytes += size;
    }
    if (!rows) {
      cursor.kind++;
      cursor.after = "";
    }
    this.statements.get("UPDATE rm_models SET cursor=? WHERE id=?").run(JSON.stringify(cursor), model.id);
  }

  private dirty(model: CompiledModel) {
    const rows = this.statements
      .get("SELECT item,version FROM rm_dirty WHERE model=? ORDER BY item LIMIT ?")
      .all(model.id, BATCH_ROWS) as { item: string; version: number }[];
    let bytes = 0;
    for (const row of rows) {
      const source = this.statements
        .get(`SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE id=?`)
        .get(row.item) as SourceRow | null;
      if (normalizeRelatedDirty(model, row.item, this.statements, modelSourceRead(this.statements))) {
        this.statements
          .get("DELETE FROM rm_dirty WHERE model=? AND item=? AND version=?")
          .run(model.id, row.item, row.version);
        continue;
      }
      const size = modelSourceBytes(model, source, this.statements);
      if (bytes && bytes + size > BATCH_BYTES) break;
      if (source) this.put(model, source);
      else this.statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(row.item);
      bytes += size;
      this.statements
        .get("DELETE FROM rm_dirty WHERE model=? AND item=? AND version=?")
        .run(model.id, row.item, row.version);
    }
    return rows.length > 0;
  }

  step(model: CompiledModel) {
    if (modelFileFields(model).length)
      throw new ReadModelError("model_not_ready", "File values need outside-plan preparation");
    return this.store.readModelPlan(() => {
      const state = this.state(model);
      if (state.ready) return true;
      drainModelRelation(model, this.statements);
      if (state.error) throw new ReadModelError("model_not_ready", state.error);
      if (this.retireReset(model)) return false;
      if (!state.backfilled) this.backfill(model, state);
      else if (!this.dirty(model) && !modelRelatedPending(model.id, this.statements)) {
        this.statements.get("UPDATE rm_models SET ready=1,stamp=stamp+1 WHERE id=?").run(model.id);
        return true;
      }
      return false;
    });
  }

  fileStep(model: CompiledModel, signal: AbortSignal) {
    return this.fileBuilder.step(model, signal);
  }

  assertProfiles(bundle: CompiledBundle) {
    if (Object.values(bundle.models).some((model) => modelFileFields(model).length)) this.values.assertAvailable();
  }

  /** A missing selected cache schedules only its current source row; canonical data stays untouched. */
  retryValues(model: CompiledModel, item: string) {
    this.store.readModelPlan(() => {
      this.statements
        .get(`INSERT INTO rm_dirty VALUES(?,?,(SELECT generation FROM rm_clock WHERE id=1))
        ON CONFLICT(model,item) DO UPDATE SET version=max(rm_dirty.version,excluded.version)`)
        .run(model.id, item);
      this.statements.get("UPDATE rm_models SET ready=0,error=NULL,stamp=stamp+1 WHERE id=?").run(model.id);
    });
  }

  fault(model: CompiledModel, error: ModelProjectionFailure) {
    this.store.readModelPlan(() => {
      this.statements
        .get("UPDATE rm_models SET ready=0,error=? WHERE id=?")
        .run(`Projection of ${error.item} failed`, model.id);
    });
  }

  admitted(bundle: CompiledBundle) {
    const row = this.statements
      .get("SELECT context FROM rm_heads WHERE owner=? AND bundle=?")
      .get(bundle.owner, bundle.definition.id) as { context: string } | null;
    return row?.context === bundle.id;
  }

  pinned(bundle: CompiledBundle) {
    return this.installations.pinned(bundle.owner, bundle.id);
  }

  tryAdmit(bundle: CompiledBundle) {
    if (this.admitted(bundle)) return true;
    return this.store.readModelPlan(() => {
      if (this.installations.row(bundle.owner, bundle.definition.id))
        throw new ReadModelError("model_source_changed", "This cache head belongs to a runtime installation");
      for (const model of Object.values(bundle.models)) {
        if (!this.state(model).ready) return false;
      }
      this.statements
        .get(`INSERT INTO rm_heads VALUES(?,?,?) ON CONFLICT(owner,bundle)
        DO UPDATE SET context=excluded.context`)
        .run(bundle.owner, bundle.definition.id, bundle.id);
      return true;
    });
  }

  stop(model: CompiledModel) {
    const stopped = this.store.readModelPlan(() => {
      if (this.retirement.pinned(model.id)) return false;
      this.statements.get("DELETE FROM rm_sources WHERE model=?").run(model.id);
      this.statements.get("UPDATE rm_models SET ready=0 WHERE id=?").run(model.id);
      return true;
    });
    if (!stopped) return false;
    this.materializers.get(model.id)?.();
    this.materializers.delete(model.id);
    return true;
  }

  retire(model: CompiledModel) {
    return this.retirement.step(model.id);
  }

  async close() {
    for (const unregister of this.materializers.values()) unregister();
    this.materializers.clear();
    try {
      await this.profiles.close();
      await this.profiles.collect(() => {});
      await this.values.close();
    } finally {
      this.statements.close();
    }
  }
}
