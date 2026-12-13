import { createHash } from "node:crypto";
import type { Store } from "../store/store";
import { declaredModelBranches } from "./membership-layout";
import { modelRelationNodes } from "./relation-project";
import { registerModelRelations, relatedIndex } from "./relation-state";
import {
  modelEqualityFields,
  modelOrderColumns,
  modelPredicateFields,
  modelSeekFields,
  modelTable,
  modelValueSql,
} from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledBundle, CompiledModel, ModelOrder, ModelPlan, ModelPredicate } from "./types";

/** Fixed trusted recipe layouts; no request SQL or extension callback enters registration. */
export const registerModelStorage = (
  store: Store,
  statements: ModelStatements,
  bundle: CompiledBundle,
  model: CompiledModel,
) => {
  const index = (columns: readonly string[]) => {
    const unique = [...new Set(columns)];
    const id = createHash("sha256")
      .update(JSON.stringify([model.id, unique]))
      .digest("hex");
    store.idx.db.exec(`CREATE INDEX IF NOT EXISTS rm_index_${id} ON ${modelTable(model.id)}(${unique.join(",")})`);
  };
  const table = modelTable(model.id);
  store.idx.db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
    item TEXT PRIMARY KEY,tie TEXT NOT NULL,data TEXT NOT NULL
  ) WITHOUT ROWID`);
  store.idx.db.exec(`CREATE INDEX IF NOT EXISTS rm_tie_${model.id} ON ${table}(tie)`);
  statements.get(`INSERT OR IGNORE INTO rm_models(id,owner,fingerprint,definition) VALUES(?,?,?,?)`).run(
    model.id,
    bundle.owner,
    bundle.fingerprint,
    JSON.stringify({
      bundle: bundle.definition.id,
      context: bundle.id,
      name: model.name,
      definition: model.definition,
    }),
  );
  registerModelRelations(model, statements);
  for (const kind of model.definition.kinds)
    statements.get("INSERT OR IGNORE INTO rm_sources VALUES(?,?)").run(model.id, kind);
  for (const plan of Object.values(bundle.definition.plans)) {
    if (plan.model !== model.name) continue;
    if (plan.orderBy.some((order) => order.localeParameter !== undefined || model.deferred?.has(order.field))) continue;
    for (const branch of declaredModelBranches(plan.where)) {
      const prefix = modelSeekFields(branch).map((field) => modelValueSql("h", field));
      const residual = modelPredicateFields(plan.where, model).flatMap((field) => [
        modelValueSql("h", field),
        modelValueSql("v", field),
      ]);
      index([...prefix, ...modelOrderColumns(model, plan.orderBy).map((c) => `${c.sql} ${c.direction}`), ...residual]);
      for (const summary of Object.values(plan.summaries ?? {})) {
        const groups: ModelOrder[] = (summary.groupBy ?? []).map((field) => ({ field, direction: "asc" }));
        const metrics = Object.values(summary.metrics ?? {}).flatMap((metric) => [
          modelValueSql("v", metric.field),
          ...modelPredicateFields(metric.when, model).flatMap((field) => [
            modelValueSql("h", field),
            modelValueSql("v", field),
          ]),
        ]);
        index([
          ...prefix,
          ...modelOrderColumns(model, groups).map((c) => `${c.sql} ${c.direction}`),
          ...metrics,
          ...residual,
        ]);
        if (summary.fingerprint)
          index([...prefix, "tie", ...summary.fingerprint.map((field) => modelValueSql("h", field)), ...residual]);
      }
    }
  }
};

const relationPredicateIndexes = (statements: ModelStatements, model: CompiledModel, predicate?: ModelPredicate) => {
  if (!predicate) return;
  if ("all" in predicate || "any" in predicate) {
    for (const node of "all" in predicate ? predicate.all : predicate.any)
      relationPredicateIndexes(statements, model, node);
  } else if ("not" in predicate) relationPredicateIndexes(statements, model, predicate.not);
  else if ("relation" in predicate) {
    const relation = model.relations![predicate.relation];
    relatedIndex(statements, relation.target, [
      modelValueSql("h", relation.targetField),
      ...modelEqualityFields(predicate.where).map((field) => modelValueSql("h", field)),
      "item",
      ...modelPredicateFields(predicate.where, relation.target).flatMap((field) => [
        modelValueSql("h", field),
        modelValueSql("v", field),
      ]),
    ]);
    relationPredicateIndexes(statements, relation.target, predicate.where);
  }
};

/** Both maintenance ranges and existential predicates use the same generated metadata table. */
export const registerRelationIndexes = (
  statements: ModelStatements,
  models: readonly CompiledModel[],
  plans: readonly ModelPlan[] = [],
) => {
  for (const model of models) {
    for (const relation of Object.values(model.relations ?? {})) {
      relatedIndex(statements, model, [modelValueSql("h", relation.sourceField), "item"]);
      relatedIndex(statements, relation.target, [modelValueSql("h", relation.targetField), "item"]);
    }
    for (const plan of plans) if (plan.model === model.name) relationPredicateIndexes(statements, model, plan.where);
    for (const node of modelRelationNodes(model)) {
      const relation = model.relations![node.relation];
      relatedIndex(statements, relation.target, [
        modelValueSql("h", relation.targetField),
        ...modelEqualityFields(node.where).map((field) => modelValueSql("h", field)),
        "item",
        ...modelPredicateFields(node.where).flatMap((field) => [modelValueSql("h", field), modelValueSql("v", field)]),
      ]);
    }
  }
};
