import type { JsonObject } from "../core/types";
import { visibleJson } from "../store/document-storage";
import type { Store } from "../store/store";
import { ReadModelError } from "./errors";
import { modelFileFields } from "./file-fields";
import { normalizeRelatedDirty } from "./relation-materializer";
import { modelRelationWitness, modelSourceRead, projectModelSource, validateRelationWitness } from "./relation-project";
import { modelSourceBytes } from "./relation-rows";
import { drainModelRelation, modelRelatedPending, noteModelRow } from "./relation-state";
import { modelRowData, modelStringKey, modelTable } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel } from "./types";
import type { ModelPreparedValues, ModelValueStore } from "./value-store";

interface State {
  ready: number;
  stamp: number;
  cursor: string;
  backfilled: number;
  error: string | null;
}
interface Source {
  id: string;
  kind: string;
  val: string;
  vdel: number;
}
interface Captured {
  item: string;
  source: Source | null;
  version?: number;
}
interface Attempt {
  state: State;
  generation: number;
  rows: Captured[];
  related: ReturnType<typeof modelRelationWitness>;
  next?: string;
}
interface Prepared {
  captured: Captured;
  fields?: JsonObject;
  values: ModelPreparedValues;
  metadata?: { publish(): void; close(): void | Promise<void> };
}
export interface ModelPreparationHooks {
  drain?(model: CompiledModel): boolean;
  prepare(
    model: CompiledModel,
    item: string,
    fields: JsonObject,
    values: ModelPreparedValues,
    signal: AbortSignal,
  ): Promise<{ publish(): void; close(): void | Promise<void> }>;
  remove(model: CompiledModel, item: string): void;
}
// Bound synchronous publication across every index, even for cached file values.
const ROWS = 128;
const BYTES = 4 * 1024 * 1024;

/** Payload snapshots and I/O stay outside Store plans; only checked refs/metadata publish inside them. */
export class ModelFileBuilder {
  constructor(
    private readonly store: Store,
    private readonly statements: ModelStatements,
    private readonly values: ModelValueStore,
    private readonly hooks?: ModelPreparationHooks,
  ) {}

  private state(model: CompiledModel) {
    const state = this.statements
      .get("SELECT ready,stamp,cursor,backfilled,error FROM rm_models WHERE id=?")
      .get(model.id) as State | null;
    if (!state) throw new ReadModelError("model_source_changed");
    return state;
  }

  private source(item: string) {
    return this.statements
      .get(`SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE id=?`)
      .get(item) as Source | null;
  }

  private reset(model: CompiledModel) {
    const reset = this.statements.get("SELECT version FROM rm_resets WHERE model=?").get(model.id) as {
      version: number;
    } | null;
    if (!reset) return false;
    const rows = this.statements.get(`SELECT item FROM ${modelTable(model.id)} ORDER BY item LIMIT ?`).all(ROWS) as {
      item: string;
    }[];
    for (const { item } of rows) {
      this.hooks?.remove(model, item);
      this.values.forget(model.id, item);
      this.statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(item);
    }
    if (!rows.length) {
      this.statements.get("UPDATE rm_models SET cursor='',backfilled=0,error=NULL WHERE id=?").run(model.id);
      this.statements.get("DELETE FROM rm_resets WHERE model=? AND version=?").run(model.id, reset.version);
    }
    return true;
  }

  private backfill(model: CompiledModel, state: State) {
    const cursor = state.cursor
      ? (JSON.parse(state.cursor) as { kind: number; after: string })
      : { kind: 0, after: "" };
    const kind = [...new Set(model.definition.kinds)].sort()[cursor.kind];
    if (!kind) {
      this.statements.get("UPDATE rm_models SET backfilled=1 WHERE id=?").run(model.id);
      return;
    }
    let bytes = 0;
    const rows: Captured[] = [];
    for (const source of this.statements
      .get(`SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE kind=? AND vdel=0 AND id>? ORDER BY id LIMIT ?`)
      .iterate(kind, cursor.after, ROWS) as Iterable<Source>) {
      const size = modelSourceBytes(model, source, this.statements);
      if (rows.length && bytes + size > BYTES) break;
      rows.push({ item: source.id, source });
      bytes += size;
      cursor.after = source.id;
    }
    if (!rows.length) {
      cursor.kind++;
      cursor.after = "";
    }
    return { rows, next: JSON.stringify(cursor) };
  }

  private dirty(model: CompiledModel) {
    const pending = this.statements
      .get("SELECT item,version FROM rm_dirty WHERE model=? ORDER BY item LIMIT ?")
      .all(model.id, ROWS) as { item: string; version: number }[];
    const rows: Captured[] = [];
    let bytes = 0;
    for (const entry of pending) {
      const source = this.source(entry.item);
      if (normalizeRelatedDirty(model, entry.item, this.statements, modelSourceRead(this.statements))) {
        this.statements
          .get("DELETE FROM rm_dirty WHERE model=? AND item=? AND version=?")
          .run(model.id, entry.item, entry.version);
        continue;
      }
      const size = modelSourceBytes(model, source, this.statements);
      if (rows.length && bytes + size > BYTES) break;
      rows.push({ ...entry, source });
      bytes += size;
    }
    return rows;
  }

  private capture(model: CompiledModel): Attempt | boolean {
    const state = this.state(model);
    if (this.hooks?.drain?.(model)) return false;
    if (state.ready) return true;
    drainModelRelation(model, this.statements);
    if (state.error) throw new ReadModelError("model_not_ready", state.error);
    if (this.reset(model)) return false;
    const generation = (
      this.statements.get("SELECT generation FROM rm_clock WHERE id=1").get() as { generation: number }
    ).generation;
    const related = modelRelationWitness(model, this.statements);
    if (!state.backfilled) {
      const batch = this.backfill(model, state);
      return batch ? { state, generation, related, ...batch } : false;
    }
    const rows = this.dirty(model);
    if (rows.length) return { state, generation, related, rows };
    if (modelRelatedPending(model.id, this.statements)) return false;
    this.statements.get("UPDATE rm_models SET ready=1,stamp=stamp+1 WHERE id=?").run(model.id);
    return true;
  }

  private async prepare(model: CompiledModel, captured: Captured, signal: AbortSignal): Promise<Prepared> {
    const source = captured.source;
    if (!source || source.vdel || !model.definition.kinds.includes(source.kind)) return { captured, values: new Map() };
    const fields = projectModelSource(model, source, this.statements);
    const values = await this.values.prepare(model, fields, signal);
    try {
      return {
        captured,
        fields,
        values,
        metadata: await this.hooks?.prepare(model, captured.item, fields, values, signal),
      };
    } catch (error) {
      this.values.release(values);
      throw error;
    }
  }

  private same(current: Source | null, captured: Source | null) {
    return current === null
      ? captured === null
      : captured !== null &&
          current.kind === captured.kind &&
          current.vdel === captured.vdel &&
          current.val === captured.val;
  }

  private publish(model: CompiledModel, captured: Attempt, prepared: readonly Prepared[], signal: AbortSignal) {
    signal.throwIfAborted();
    const state = this.state(model);
    if (!validateRelationWitness(captured.related, this.statements)) return;
    if (
      state.cursor !== captured.state.cursor ||
      state.backfilled !== captured.state.backfilled ||
      this.statements.get("SELECT 1 FROM rm_resets WHERE model=?").get(model.id)
    )
      return;
    for (const row of prepared) {
      const item = row.captured.item;
      if (!this.same(this.source(item), row.captured.source)) {
        this.statements
          .get(`INSERT INTO rm_dirty VALUES(?,?,(SELECT generation FROM rm_clock WHERE id=1))
          ON CONFLICT(model,item) DO UPDATE SET version=max(rm_dirty.version,excluded.version)`)
          .run(model.id, item);
        continue;
      }
      const previous = this.statements.get(`SELECT data FROM ${modelTable(model.id)} WHERE item=?`).get(item) as {
        data: string;
      } | null;
      if (row.fields) {
        row.metadata?.publish();
        if (modelFileFields(model).length) this.values.publish(model, item, row.values);
        this.statements
          .get(`INSERT OR REPLACE INTO ${modelTable(model.id)} VALUES(?,?,?)`)
          .run(item, modelStringKey(item), modelRowData(model, row.fields));
      } else {
        this.hooks?.remove(model, item);
        this.values.forget(model.id, item);
        this.statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(item);
      }
      const current = this.statements.get(`SELECT data FROM ${modelTable(model.id)} WHERE item=?`).get(item) as {
        data: string;
      } | null;
      noteModelRow(this.statements, model, previous?.data ?? null, current?.data ?? null);
      this.statements
        .get("DELETE FROM rm_dirty WHERE model=? AND item=? AND version<=?")
        .run(model.id, item, row.captured.version ?? captured.generation);
    }
    if (captured.next !== undefined)
      this.statements.get("UPDATE rm_models SET cursor=? WHERE id=?").run(captured.next, model.id);
  }

  async step(model: CompiledModel, signal: AbortSignal) {
    if (modelFileFields(model).length) this.values.initialize();
    const captured = this.store.readModelPlan(() => {
      signal.throwIfAborted();
      return this.capture(model);
    });
    if (typeof captured === "boolean") return captured;
    const prepared: Prepared[] = [];
    let failure: unknown;
    let failed = false;
    try {
      for (const row of captured.rows) {
        signal.throwIfAborted();
        prepared.push(await this.prepare(model, row, signal));
        if (prepared.length % 16 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
      }
      this.store.readModelPlan(() => this.publish(model, captured, prepared, signal));
      await this.store.durable();
    } catch (error) {
      failure = error;
      failed = true;
    }
    const cleanup: unknown[] = [];
    for (const row of prepared)
      try {
        await row.metadata?.close();
      } catch (error) {
        cleanup.push(error);
      } finally {
        this.values.release(row.values);
      }
    try {
      await this.values.collect(() => {});
    } catch (error) {
      cleanup.push(error);
    }
    if (cleanup.length)
      throw new AggregateError([...(failed ? [failure] : []), ...cleanup], "Value preparation and cleanup failed");
    if (failed) throw failure;
    return false;
  }
}
