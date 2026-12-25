import type { JsonObject } from "../core/types";
import { fenceModelRelations } from "./relation-fence";
import { linkedRows } from "./relation-members";
import { modelRelationNodes } from "./relation-project";
import { modelTable, modelValueSql } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel } from "./types";
import { modelHash } from "./values";

export { fenceModelRelations } from "./relation-fence";

export const initializeModelRelations = (statements: ModelStatements) => {
  statements
    .get(`CREATE TABLE IF NOT EXISTS rm_related (
    model TEXT NOT NULL,relation TEXT NOT NULL,target TEXT NOT NULL,source TEXT NOT NULL,
    source_field TEXT NOT NULL,target_field TEXT NOT NULL,prefix TEXT,kind TEXT,
    PRIMARY KEY(model,relation)) WITHOUT ROWID`)
    .run();
  statements.get("CREATE INDEX IF NOT EXISTS rm_related_target ON rm_related(target,model,relation)").run();
  statements
    .get(`CREATE TABLE IF NOT EXISTS rm_related_work (
    model TEXT NOT NULL,relation TEXT NOT NULL,key TEXT NOT NULL,version INTEGER NOT NULL,cursor TEXT NOT NULL,
    PRIMARY KEY(model,relation,key)) WITHOUT ROWID`)
    .run();
};

export const registerModelRelations = (model: CompiledModel, statements: ModelStatements) => {
  for (const node of modelRelationNodes(model)) {
    const edge = model.relations![node.relation];
    statements
      .get("INSERT OR IGNORE INTO rm_related VALUES(?,?,?,?,?,?,?,?)")
      .run(
        model.id,
        node.relation,
        edge.target.id,
        model.relationBase ?? model.id,
        edge.sourceField,
        edge.targetField,
        edge.canonical?.prefix ?? null,
        edge.canonical?.kind ?? null,
      );
    for (const kind of edge.target.definition.kinds)
      statements.get("INSERT OR IGNORE INTO rm_sources VALUES(?,?)").run(model.id, kind);
  }
};

export const queueModelRelation = (statements: ModelStatements, model: string, relation: string, key: string) => {
  statements
    .get(`INSERT INTO rm_related_work VALUES(?,?,?,1,'')
    ON CONFLICT(model,relation,key) DO UPDATE SET version=version+1,cursor=''`)
    .run(model, relation, key);
  statements.get("UPDATE rm_models SET error=NULL WHERE id=?").run(model);
  fenceModelRelations(statements, model);
};

/** A pair result changes without another source tick; invalidate dependent metadata in this same plan. */
export const noteModelRow = (
  statements: ModelStatements,
  model: CompiledModel,
  before: string | null,
  after: string | null,
) => {
  if (before === after) return;
  const dependents = statements
    .get("SELECT model,relation,target_field FROM rm_related WHERE target=?")
    .all(model.id) as {
    model: string;
    relation: string;
    target_field: string;
  }[];
  if (!dependents.length) return;
  const values = [before, after].map((data) => (data ? (JSON.parse(data) as { v: JsonObject }).v : {}));
  for (const edge of dependents)
    for (const key of new Set(values.map((value) => value[edge.target_field])))
      if (typeof key === "string") queueModelRelation(statements, edge.model, edge.relation, key);
};

export const modelRelatedPending = (model: string, statements: ModelStatements) =>
  !!statements.get("SELECT 1 FROM rm_related_work WHERE model=? LIMIT 1").get(model);

/** One indexed metadata page is queued before the ordinary body builder captures/acknowledges units. */
export const drainModelRelation = (model: CompiledModel, statements: ModelStatements) => {
  const work = statements
    .get(`SELECT w.relation,w.key,w.version,w.cursor,e.source,e.source_field
    FROM rm_related_work w JOIN rm_related e ON e.model=w.model AND e.relation=w.relation
    WHERE w.model=? ORDER BY w.relation,w.key LIMIT 1`)
    .get(model.id) as {
    relation: string;
    key: string;
    version: number;
    cursor: string;
    source: string;
    source_field: string;
  } | null;
  if (!work) return false;
  const sql = `SELECT item FROM ${modelTable(work.source)} WHERE ${modelValueSql("h", work.source_field)}=? AND item>? ORDER BY item LIMIT ?`;
  const edge = model.relations![work.relation];
  const rows =
    edge.membership === "contains"
      ? linkedRows(statements, work.source, work.source_field, modelHash(work.key), work.cursor)
      : (statements.indexed(sql, [
          edge.membership === "containedBy" ? work.key : modelHash(work.key),
          work.cursor,
          500,
        ]) as { item: string }[]);
  for (const { item } of rows)
    statements
      .get(`INSERT INTO rm_dirty VALUES(?,?,(SELECT generation FROM rm_clock WHERE id=1))
    ON CONFLICT(model,item) DO UPDATE SET version=max(rm_dirty.version,excluded.version)`)
      .run(model.id, item);
  if (rows.length === 500)
    statements
      .get(`UPDATE rm_related_work SET cursor=? WHERE model=? AND relation=? AND key=? AND version=?`)
      .run(rows.at(-1)!.item, model.id, work.relation, work.key, work.version);
  else
    statements
      .get("DELETE FROM rm_related_work WHERE model=? AND relation=? AND key=? AND version=?")
      .run(model.id, work.relation, work.key, work.version);
  return true;
};

export const relatedIndex = (statements: ModelStatements, model: CompiledModel, columns: readonly string[]) => {
  const unique = [...new Set(columns)];
  const key = modelHash([model.id, unique]);
  statements.get(`CREATE INDEX IF NOT EXISTS rm_related_${key} ON ${modelTable(model.id)}(${unique.join(",")})`).run();
};

export const removeModelRelations = (id: string, statements: ModelStatements, allowance: number) => {
  if (allowance <= 0) return modelRelatedPending(id, statements) ? 1 : 0;
  const work = statements
    .get("SELECT relation,key FROM rm_related_work WHERE model=? ORDER BY relation,key LIMIT ?")
    .all(id, allowance) as { relation: string; key: string }[];
  for (const row of work)
    statements.get("DELETE FROM rm_related_work WHERE model=? AND relation=? AND key=?").run(id, row.relation, row.key);
  if (!work.length) statements.get("DELETE FROM rm_related WHERE model=?").run(id);
  return work.length;
};
