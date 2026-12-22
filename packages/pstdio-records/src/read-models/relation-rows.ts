import { modelPairSource, modelSourceRead, projectModelSource } from "./relation-project";
import { noteModelRow } from "./relation-state";
import type { ModelSource, ModelSourceRead } from "./relation-types";
import { modelRowData, modelStringKey, modelTable } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel } from "./types";

export const readModelRow = (model: CompiledModel, item: string, statements: ModelStatements) => {
  const row = statements.get(`SELECT data FROM ${modelTable(model.id)} WHERE item=?`).get(item) as {
    data: string;
  } | null;
  return row?.data ?? null;
};

export const writeModelSource = (
  model: CompiledModel,
  source: ModelSource,
  statements: ModelStatements,
  options: { selected?: readonly string[]; read?: ModelSourceRead; notify?: boolean } = {},
) => {
  const before = readModelRow(model, source.id, statements);
  let after: string | null = null;
  if (!source.vdel && model.definition.kinds.includes(source.kind))
    after = modelRowData(model, projectModelSource(model, source, statements, options.selected, options.read));
  if (before !== after) {
    if (after === null) statements.get(`DELETE FROM ${modelTable(model.id)} WHERE item=?`).run(source.id);
    else
      statements
        .get(`INSERT OR REPLACE INTO ${modelTable(model.id)} VALUES(?,?,?)`)
        .run(source.id, modelStringKey(source.id), after);
    if (options.notify !== false) noteModelRow(statements, model, before, after);
  }
  return { before, after };
};

/** Count both current bodies. The caller preserves the first-indivisible-unit progress exception. */
export const modelSourceBytes = (model: CompiledModel, source: ModelSource | null, statements: ModelStatements) => {
  if (!source) return 0;
  let bytes = Buffer.byteLength(typeof source.val === "string" ? source.val : JSON.stringify(source.val));
  const pairs = Object.values(model.relations ?? {}).filter((relation) => relation.canonical);
  if (!pairs.length || source.vdel || !model.definition.kinds.includes(source.kind)) return bytes;
  const value = typeof source.val === "string" ? JSON.parse(source.val) : source.val;
  const fields = model.extract(
    value,
    pairs.map((relation) => relation.sourceField),
    source,
  );
  for (const relation of pairs) {
    const target = modelPairSource(relation, fields[relation.sourceField], modelSourceRead(statements));
    if (target) bytes += Buffer.byteLength(typeof target.val === "string" ? target.val : JSON.stringify(target.val));
  }
  return bytes;
};
