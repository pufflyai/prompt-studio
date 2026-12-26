import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { isModelFileField, modelFileFields } from "./file-fields";
import type { CompiledModel, ModelOrder, ModelPredicate } from "./types";
import { modelHash } from "./values";

export const modelTable = (id: string) => {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new ReadModelError("model_input_invalid", "Invalid model generation");
  return `rm_rows_${id}`;
};
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
export const modelValueSql = (lane: "v" | "h" | "o", field: string, column = "data") =>
  `json_extract(${column},${literal(`$.${JSON.stringify(lane)}.${JSON.stringify(field)}`)})`;
export const modelValueTypeSql = (field: string, column = "data") =>
  `json_type(${column},${literal(`$."v".${JSON.stringify(field)}`)})`;
export const modelFieldTypeSql = (model: CompiledModel, field: string) =>
  isModelFileField(model.definition.fields[field])
    ? `json_extract(data,${literal(`$."t".${JSON.stringify(field)}`)})`
    : modelValueTypeSql(field);

/** Index tokens preserve the current code-point string order, including lone surrogate code units. */
export const modelStringKey = (value: string) =>
  Array.from(value, (character) => character.codePointAt(0)!.toString(16).padStart(8, "0")).join("");

export const modelStringFromKey = (key: string) => {
  let value = "";
  for (let offset = 0; offset < key.length; offset += 8)
    value += String.fromCodePoint(Number.parseInt(key.slice(offset, offset + 8), 16));
  return value;
};

const fileValueTag = (value: Json) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value === "string" ? "text" : "object";
};
const inlineFileMetadata = (model: CompiledModel, value: JsonObject) => {
  const inline: JsonObject = Object.create(null);
  const tags: JsonObject = Object.create(null);
  for (const field of model.fields) {
    const current = value[field];
    if (current === undefined) continue;
    if (!isModelFileField(model.definition.fields[field])) inline[field] = current;
    else tags[field] = fileValueTag(current);
  }
  return { inline, tags };
};

export const modelRowData = (model: CompiledModel, value: JsonObject) => {
  const hashes: JsonObject = Object.create(null);
  const orders: JsonObject = Object.create(null);
  for (const field of model.fields) {
    hashes[field] = modelHash(value[field] ?? null);
    if (typeof value[field] === "string" && !isModelFileField(model.definition.fields[field]))
      orders[field] = modelStringKey(value[field]);
  }
  if (modelFileFields(model).length) {
    const { inline, tags } = inlineFileMetadata(model, value);
    return JSON.stringify({ v: inline, h: hashes, o: orders, t: tags });
  }
  return JSON.stringify({ v: value, h: hashes, o: orders });
};

export interface ModelOrderColumn {
  sql: string;
  direction: "asc" | "desc";
}
export const modelNullRankSql = (field: string, column = "data") =>
  `CASE WHEN ${modelValueTypeSql(field, column)} IS NULL OR ${modelValueTypeSql(field, column)}='null' THEN 1 ELSE 0 END`;
export const modelOrderValueSql = (model: CompiledModel, field: string, column = "data") => {
  const string = model.definition.fields[field].type === "string";
  return `coalesce(${modelValueSql(string ? "o" : "v", field, column)},${string ? "''" : "0"})`;
};
export const modelOrderColumns = (model: CompiledModel, order: readonly ModelOrder[]): ModelOrderColumn[] => [
  ...order.flatMap((entry) => {
    const field = model.definition.fields[entry.field];
    if (!field) throw new ReadModelError("model_input_invalid", "Unknown order field");
    if (isModelFileField(field))
      throw new ReadModelError("model_shape_unsupported", "This order needs its file comparison profile");
    return [
      {
        sql: modelNullRankSql(entry.field),
        direction: "asc" as const,
      },
      {
        sql: modelOrderValueSql(model, entry.field),
        direction: entry.direction,
      },
    ];
  }),
  { sql: "tie", direction: "asc" },
];

/** Unconditional equalities are the physical prefix; remaining tests use the ordered covering range. */
export const modelEqualityFields = (predicate?: ModelPredicate): string[] => {
  if (!predicate) return [];
  if ("all" in predicate) return [...new Set(predicate.all.flatMap(modelEqualityFields))].sort();
  return "field" in predicate && predicate.op === "eq" ? [predicate.field] : [];
};

/** Membership streams become equality seeks, retaining the same declared ordered page. */
export const modelSeekFields = (predicate?: ModelPredicate): string[] => {
  if (!predicate) return [];
  if ("all" in predicate) return [...new Set(predicate.all.flatMap(modelSeekFields))].sort();
  return "field" in predicate && (predicate.op === "eq" || predicate.op === "in") ? [predicate.field] : [];
};

export const modelPredicateFields = (predicate?: ModelPredicate, model?: CompiledModel): string[] => {
  if (!predicate) return [];
  if ("all" in predicate || "any" in predicate)
    return [
      ...new Set(
        ("all" in predicate ? predicate.all : predicate.any).flatMap((node) => modelPredicateFields(node, model)),
      ),
    ];
  if ("not" in predicate) return modelPredicateFields(predicate.not, model);
  if ("relation" in predicate) {
    const source = model?.relations?.[predicate.relation]?.sourceField;
    return source ? [source] : [];
  }
  return "field" in predicate ? [predicate.field] : [];
};

/** These expressions are explicitly equal to zero in the emitted positive range predicates. */
export const modelFixedNullRanks = (predicate: ModelPredicate | undefined, args: JsonObject): string[] => {
  if (!predicate) return [];
  if ("all" in predicate) return [...new Set(predicate.all.flatMap((child) => modelFixedNullRanks(child, args)))];
  if (!("field" in predicate) || !["gt", "gte", "lt", "lte"].includes(predicate.op) || !("value" in predicate))
    return [];
  const value = predicate.value;
  const actual =
    value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "parameter")
      ? args[String(value.parameter)]
      : value;
  return actual === null ? [] : [modelNullRankSql(predicate.field)];
};
