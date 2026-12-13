import { createHash } from "node:crypto";
import type { Store } from "../store/store";
import { modelEqualityFields, modelOrderColumns, modelPredicateFields, modelTable, modelValueSql } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledBundle, CompiledModel, ModelOrder } from "./types";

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
  for (const kind of model.definition.kinds)
    statements.get("INSERT OR IGNORE INTO rm_sources VALUES(?,?)").run(model.id, kind);
  for (const plan of Object.values(bundle.definition.plans)) {
    if (plan.model !== model.name) continue;
    if (plan.orderBy.some((order) => order.localeParameter !== undefined || model.deferred?.has(order.field))) continue;
    const prefix = modelEqualityFields(plan.where).map((field) => modelValueSql("h", field));
    const residual = modelPredicateFields(plan.where).flatMap((field) => [
      modelValueSql("h", field),
      modelValueSql("v", field),
    ]);
    index([...prefix, ...modelOrderColumns(model, plan.orderBy).map((c) => `${c.sql} ${c.direction}`), ...residual]);
    for (const summary of Object.values(plan.summaries ?? {})) {
      const groups: ModelOrder[] = (summary.groupBy ?? []).map((field) => ({ field, direction: "asc" }));
      const metrics = Object.values(summary.metrics ?? {}).map((metric) => modelValueSql("v", metric.field));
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
};
