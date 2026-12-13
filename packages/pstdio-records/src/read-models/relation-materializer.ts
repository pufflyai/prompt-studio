import type { RecordState } from "../core/types";
import { ModelProjectionFailure } from "./projection-error";
import { modelItemKey } from "./relation-keys";
import { readModelRow, writeModelSource } from "./relation-rows";
import { fenceModelRelations, modelRelatedPending, noteModelRow, queueModelRelation } from "./relation-state";
import type { ModelSource, ModelSourceRead } from "./relation-types";
import { modelTable, modelValueSql } from "./sql";
import type { ModelStatements } from "./statements";
import type { ModelMaterializer } from "./storage-state";
import type { CompiledModel } from "./types";
import { modelHash } from "./values";

const source = (record: RecordState): ModelSource => ({
  id: record.id,
  kind: record.kind,
  val: record.val,
  vdel: record.vdeleted ? 1 : 0,
});

const repairTargets = (
  model: CompiledModel,
  statements: ModelStatements,
  records: readonly RecordState[],
  apply: (id: string) => void,
) => {
  for (const [name, relation] of Object.entries(model.relations ?? {})) {
    if (!relation.canonical) continue;
    const keys = new Set(
      records.map((record) => modelItemKey(record.id, relation.canonical!.prefix)).filter((key) => key !== undefined),
    );
    for (const key of keys) {
      const sql = `SELECT item FROM ${modelTable(model.id)} WHERE ${modelValueSql("h", relation.sourceField)}=? ORDER BY item LIMIT 2`;
      const rows = statements.indexed(sql, [modelHash(key)]) as { item: string }[];
      if (rows.length === 2) queueModelRelation(statements, model.id, name, key);
      else {
        for (const { item } of rows) apply(item);
        statements.get("DELETE FROM rm_related_work WHERE model=? AND relation=? AND key=?").run(model.id, name, key);
      }
    }
  }
};

/** Row keys publish first; this finish phase alone evaluates canonical pairs from the final source view. */
export const modelPairMaterializer = (model: CompiledModel, statements: ModelStatements): ModelMaterializer => {
  const previous = new Map<string, string | null>();
  let failed = false;
  const failure = (error: unknown, item: string, version: number) => {
    if (!(error instanceof ModelProjectionFailure)) throw error;
    failed = true;
    fenceModelRelations(statements, model.id);
    statements.get("UPDATE rm_models SET ready=0,error=? WHERE id=?").run(`Projection of ${item} failed`, model.id);
    statements
      .get(`INSERT INTO rm_dirty VALUES(?,?,?) ON CONFLICT(model,item) DO UPDATE SET version=excluded.version`)
      .run(model.id, item, version);
  };
  return {
    row(record, version) {
      if (statements.get("SELECT 1 FROM rm_resets WHERE model=?").get(model.id)) return "deferred";
      if (model.definition.kinds.includes(record.kind) || readModelRow(model, record.id, statements) !== null) {
        if (!previous.has(record.id)) previous.set(record.id, readModelRow(model, record.id, statements));
        try {
          writeModelSource(model, source(record), statements, {
            selected: model.fields.filter((field) => !model.paired?.has(field) && !model.deferred?.has(field)),
            notify: false,
          });
        } catch (error) {
          failure(error, record.id, version);
          return "failed";
        }
      }
      return "applied";
    },
    finish(read, records, version) {
      try {
        if (statements.get("SELECT 1 FROM rm_resets WHERE model=?").get(model.id)) return;
        const apply = (id: string) => {
          const current = read(id) ?? { id, kind: "", val: {}, vdel: 1 };
          let result: ReturnType<typeof writeModelSource>;
          try {
            result = writeModelSource(model, current, statements, { read, notify: false });
          } catch (error) {
            failure(error, id, version);
            return;
          }
          noteModelRow(statements, model, previous.has(id) ? previous.get(id)! : result.before, result.after);
          statements.get("DELETE FROM rm_dirty WHERE model=? AND item=?").run(model.id, id);
        };
        for (const id of previous.keys()) apply(id);
        repairTargets(model, statements, records, apply);
        const pending = modelRelatedPending(model.id, statements);
        if (failed) return;
        statements
          .get(`UPDATE rm_models SET error=NULL,stamp=stamp+1,
          ready=CASE WHEN backfilled=1 AND ?=0 AND NOT EXISTS(SELECT 1 FROM rm_dirty WHERE model=?) THEN 1 ELSE 0 END WHERE id=?`)
          .run(pending ? 1 : 0, model.id, model.id);
      } finally {
        previous.clear();
        failed = false;
      }
    },
  };
};

/** Closed materializers leave actual item IDs dirty; reconstruct their canonical target key on reopen. */
export const normalizeRelatedDirty = (
  model: CompiledModel,
  item: string,
  statements: ModelStatements,
  read: ModelSourceRead,
) => {
  const current = read(item);
  if (current && model.definition.kinds.includes(current.kind)) return false;
  if (readModelRow(model, item, statements) !== null) return false;
  for (const [name, relation] of Object.entries(model.relations ?? {}))
    if (relation.canonical) {
      const key = modelItemKey(item, relation.canonical.prefix);
      if (key !== undefined) {
        queueModelRelation(statements, model.id, name, key);
        return true;
      }
    }
  return false;
};
