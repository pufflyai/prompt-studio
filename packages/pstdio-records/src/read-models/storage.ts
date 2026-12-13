import type { JsonObject, RecordState } from "../core/types";
import type { Store } from "../store/store";
import { ReadModelError } from "./errors";
import { ModelFileBuilder } from "./file-builder";
import { modelFileFields } from "./file-fields";
import { ModelInstallations } from "./installations";
import { ModelProfiles } from "./profiles";
import { ModelProjectionFailure } from "./projection-error";
import { registerModelStorage } from "./registration";
import { ModelRetirement } from "./retirement";
import { modelRowData, modelStringKey, modelTable } from "./sql";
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
    this.values = new ModelValueStore(store, owner, valueRoot);
    this.fileBuilder = new ModelFileBuilder(store, this.statements, this.values);
    this.installations = new ModelInstallations(store);
    this.profiles = new ModelProfiles(store, this.statements, owner, this.values, (model) =>
      this.retirement.step(model),
    );
    this.retirement = new ModelRetirement(store, this.statements, this.installations, this.values, this.profiles);
  }

  register(bundle: CompiledBundle) {
    for (const model of Object.values(bundle.models)) if (modelFileFields(model).length) this.values.initialize();
    this.store.readModelPlan(() => {
      for (const model of Object.values(bundle.models))
        registerModelStorage(this.store, this.statements, bundle, model);
    });
    for (const model of Object.values(bundle.models)) {
      if (this.materializers.has(model.id)) continue;
      this.materializers.set(
        model.id,
        registerReadModelMaterializer(this.store.idx.db, model.id, (record) => this.materialize(model, record)),
      );
    }
  }

  state(model: CompiledModel) {
    const row = this.statements
      .get("SELECT ready,stamp,cursor,backfilled,error FROM rm_models WHERE id=?")
      .get(model.id) as ModelState | null;
    if (!row) throw new ReadModelError("model_source_changed");
    return row;
  }

  private write(model: CompiledModel, id: string, value: JsonObject) {
    let fields: JsonObject;
    try {
      fields = model.extract(value);
    } catch (error) {
      throw new ModelProjectionFailure(id, error);
    }
    const data = modelRowData(model, fields);
    const previous = this.statements.get(`SELECT data FROM ${modelTable(model.id)} WHERE item=?`).get(id) as {
      data: string;
    } | null;
    if (previous?.data === data) return;
    this.statements
      .get(`INSERT OR REPLACE INTO ${modelTable(model.id)} VALUES(?,?,?)`)
      .run(id, modelStringKey(id), data);
  }

  private put(model: CompiledModel, row: SourceRow) {
    if (row.vdel || !model.definition.kinds.includes(row.kind)) {
      this.statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(row.id);
      return;
    }
    this.write(model, row.id, JSON.parse(row.val) as JsonObject);
  }

  private materialize(model: CompiledModel, record: RecordState) {
    if (modelFileFields(model).length) return "deferred" as const;
    if (this.statements.get("SELECT 1 FROM rm_resets WHERE model=?").get(model.id)) return "deferred" as const;
    try {
      if (record.vdeleted || !model.definition.kinds.includes(record.kind))
        this.statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(record.id);
      else this.write(model, record.id, record.val);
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
      .get("SELECT id,kind,val,vdel FROM items WHERE kind=? AND vdel=0 AND id>? ORDER BY id LIMIT ?")
      .iterate(kind, cursor.after, BATCH_ROWS) as Iterable<SourceRow>) {
      const size = Buffer.byteLength(source.val);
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
        .get("SELECT id,kind,val,vdel FROM items WHERE id=?")
        .get(row.item) as SourceRow | null;
      const size = source ? Buffer.byteLength(source.val) : 0;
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
      if (state.error) throw new ReadModelError("model_not_ready", state.error);
      if (this.retireReset(model)) return false;
      if (!state.backfilled) this.backfill(model, state);
      else if (!this.dirty(model)) {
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

  admit(bundle: CompiledBundle) {
    if (this.admitted(bundle)) return;
    this.store.readModelPlan(() => {
      if (this.installations.row(bundle.owner, bundle.definition.id))
        throw new ReadModelError("model_source_changed", "This cache head belongs to a runtime installation");
      for (const model of Object.values(bundle.models)) {
        if (!this.state(model).ready) throw new ReadModelError("model_not_ready");
      }
      this.statements
        .get(`INSERT INTO rm_heads VALUES(?,?,?) ON CONFLICT(owner,bundle)
        DO UPDATE SET context=excluded.context`)
        .run(bundle.owner, bundle.definition.id, bundle.id);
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
