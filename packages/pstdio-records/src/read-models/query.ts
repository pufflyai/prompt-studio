import type { SQLQueryBindings } from "bun:sqlite";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { isModelFileField } from "./file-fields";
import { modelOverlapFields } from "./membership-layout";
import { modelMemberQuerySpecs } from "./membership-query";
import { modelWhereSql } from "./predicate";
import { type ModelRangePartition, mergeModelRanges, modelMembershipRanges } from "./relation-ranges";
import type { ModelSelectionResolver } from "./relation-types";
import {
  modelFieldTypeSql,
  modelFixedNullRanks,
  modelOrderColumns,
  modelStringFromKey,
  modelTable,
  modelValueSql,
} from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel, ModelOrder, ModelParameter, ModelPlan, ModelProjection } from "./types";
import { ModelValueUnavailable } from "./value-file-io";

export interface ModelQueryRow {
  item: string;
  [column: string]: SQLQueryBindings;
}
export interface ModelPage {
  rows: ModelProjection[];
  values?: { item: string; fields: { field: string; hash: string }[] }[];
  after?: SQLQueryBindings[];
}
export interface ModelQuerySpec {
  partition?: ModelRangePartition;
  sql: string;
  bindings: SQLQueryBindings[];
}

const validModelArgument = (descriptor: ModelParameter | undefined, value: Json) => {
  if (!descriptor) return false;
  if (value === null) return "nullable" in descriptor && descriptor.nullable === true;
  if (descriptor.type === "strings") return Array.isArray(value) && value.every((part) => typeof part === "string");
  const type = descriptor.type === "selection" ? "string" : descriptor.type;
  return typeof value === type && (typeof value !== "number" || Number.isFinite(value));
};

export const modelArguments = (plan: ModelPlan, input: JsonObject = {}) => {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ReadModelError("model_input_invalid", "Plan arguments must be an object");
  const declared = plan.parameters ?? {};
  for (const [key, value] of Object.entries(input)) {
    if (!validModelArgument(declared[key], value))
      throw new ReadModelError("model_input_invalid", `Invalid plan argument: ${key}`);
  }
  for (const [key, value] of Object.entries(declared)) {
    if (!value.optional && !Object.hasOwn(input, key))
      throw new ReadModelError("model_input_invalid", `Missing plan argument: ${key}`);
  }
  return structuredClone(input);
};

export const modelWindow = (input: { limit?: number; offset?: number; after?: readonly SQLQueryBindings[] }) => {
  const limit = input.limit ?? 100;
  const offset = input.offset ?? 0;
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0)
    throw new ReadModelError("model_input_invalid", "Invalid bounded model window");
  if (input.after && input.offset !== undefined)
    throw new ReadModelError("model_input_invalid", "A cursor cannot be combined with an offset");
  return { limit, offset };
};

/** Each disjoint range starts with an index seek; their concatenation is the requested tuple order. */
export const modelQuerySpecs = (
  model: CompiledModel,
  plan: ModelPlan,
  args: JsonObject,
  columns: readonly string[],
  order: readonly ModelOrder[],
  after?: readonly SQLQueryBindings[],
  resolveSelection?: ModelSelectionResolver,
  columnBindings: readonly SQLQueryBindings[] = [],
  splitRanges = true,
): ModelQuerySpec[] => {
  const ranges = splitRanges ? modelMembershipRanges(plan.where, args) : undefined;
  if (ranges)
    return ranges.flatMap((where, id) => {
      const partition: ModelRangePartition = {
        id,
        keys: modelOrderColumns(model, order),
        resume: (keys) =>
          modelQuerySpecs(
            model,
            { ...plan, where },
            args,
            columns,
            order,
            keys,
            resolveSelection,
            columnBindings,
            false,
          ),
      };
      return modelQuerySpecs(
        model,
        { ...plan, where },
        args,
        columns,
        order,
        after,
        resolveSelection,
        columnBindings,
        false,
      ).map((spec) => ({ ...spec, partition }));
    });
  const membership = modelMemberQuerySpecs(model, plan, args, columns, order, after, resolveSelection, columnBindings);
  if (membership) return membership;
  const where = modelWhereSql(model, plan.where, args, { parameters: plan.parameters, resolveSelection });
  const keys = modelOrderColumns(model, order);
  const fixed = new Set(modelFixedNullRanks(plan.where, args));
  const selected = [...columns, ...keys.map((key, index) => `${key.sql} AS k${index}`)].join(",");
  const ordered = keys
    .filter((key) => !fixed.has(key.sql))
    .map((key) => `${key.sql} ${key.direction}`)
    .join(",");
  const root = `SELECT ${selected} FROM ${modelTable(model.id)} WHERE ${where.sql}`;
  if (!after)
    return [{ sql: `${root} ORDER BY ${ordered} LIMIT ? OFFSET ?`, bindings: [...columnBindings, ...where.bindings] }];
  if (after.length !== keys.length || after.some((value) => typeof value !== "string" && typeof value !== "number"))
    throw new ReadModelError("model_input_invalid", "Invalid model cursor tuple");
  return keys
    .map((key, index) => {
      const equal = keys.slice(0, index).map((prior) => `${prior.sql}=?`);
      const compare = key.direction === "asc" ? ">" : "<";
      const range = [...equal, `${key.sql}${compare}?`].join(" AND ");
      // Earlier expressions are fixed in this range; retaining them makes SQLite sort mixed-direction suffixes.
      const suffix = keys
        .slice(index)
        .filter((part) => !fixed.has(part.sql))
        .map((part) => `${part.sql} ${part.direction}`)
        .join(",");
      return {
        sql: `${root} AND ${range} ORDER BY ${suffix} LIMIT ? OFFSET ?`,
        bindings: [...columnBindings, ...where.bindings, ...after.slice(0, index + 1)],
      };
    })
    .reverse();
};

export const modelRowKeys = (row: ModelQueryRow, count: number) =>
  Array.from({ length: count }, (_, index) => row[`k${index}`]);

export class ModelQuery {
  constructor(
    private readonly statements: ModelStatements,
    private readonly resolveSelection?: ModelSelectionResolver,
  ) {}
  specs(
    model: CompiledModel,
    plan: ModelPlan,
    args: JsonObject,
    columns: readonly string[],
    order: readonly ModelOrder[],
    after?: readonly SQLQueryBindings[],
    columnBindings: readonly SQLQueryBindings[] = [],
  ) {
    return modelQuerySpecs(model, plan, args, columns, order, after, this.resolveSelection, columnBindings);
  }

  admit(model: CompiledModel, plan: ModelPlan, args: JsonObject) {
    for (const spec of this.specs(model, plan, args, ["item"], plan.orderBy))
      this.statements.admit(spec.sql, [...spec.bindings, 0, 0]);
  }

  page(
    model: CompiledModel,
    plan: ModelPlan,
    args: JsonObject,
    input: {
      fields?: readonly string[];
      limit?: number;
      offset?: number;
      after?: readonly SQLQueryBindings[];
    },
  ): ModelPage {
    const { limit, offset } = modelWindow(input);
    const fields = input.fields ?? plan.fields;
    if (new Set(fields).size !== fields.length || fields.some((field) => !plan.fields.includes(field)))
      throw new ReadModelError("model_input_invalid", "Projection fields are outside the declared plan");
    if (!limit) return { rows: [] };
    const columns = [
      "item",
      ...fields.map((field, index) => {
        const descriptor = model.definition.fields[field];
        if (isModelFileField(descriptor)) return `${modelValueSql("h", field)} AS f${index}`;
        return `${modelValueSql(descriptor.type === "string" ? "o" : "v", field)} AS f${index}`;
      }),
      ...fields.map((field, index) => `${modelFieldTypeSql(model, field)} AS t${index}`),
    ];
    const found = this.read(this.specs(model, plan, args, columns, plan.orderBy, input.after), limit + 1, offset);
    const rows = found.slice(0, limit);
    return {
      values: rows
        .map((row) => ({
          item: row.item,
          fields: fields.flatMap((field, index) => {
            if (
              !isModelFileField(model.definition.fields[field]) ||
              row[`t${index}`] === null ||
              row[`t${index}`] === "null"
            )
              return [];
            const hash = row[`f${index}`];
            if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
              throw new ModelValueUnavailable(new Error("Invalid projected value hash"));
            return [{ field, hash }];
          }),
        }))
        .filter((row) => row.fields.length),
      rows: rows.map((row) => {
        const value: JsonObject = Object.create(null);
        fields.forEach((field, index) => {
          if (row[`t${index}`] === null) return;
          if (isModelFileField(model.definition.fields[field])) {
            if (row[`t${index}`] === "null") value[field] = null;
            return;
          }
          const current = row[`f${index}`];
          if (model.definition.fields[field].type === "string" && typeof current === "string") {
            value[field] = modelStringFromKey(current);
            return;
          }
          value[field] =
            model.definition.fields[field].type === "boolean" && current !== null
              ? Boolean(current)
              : (current as Json);
        });
        return { id: row.item, fields: value };
      }),
      after:
        found.length > limit ? modelRowKeys(rows.at(-1)!, modelOrderColumns(model, plan.orderBy).length) : undefined,
    };
  }

  read(specs: readonly ModelQuerySpec[], limit: number, offset = 0): ModelQueryRow[] {
    if (specs.some((spec) => spec.partition))
      return mergeModelRanges(specs, limit, offset, (ranges, size) => this.read(ranges, size));
    const result: ModelQueryRow[] = [];
    for (const spec of specs) {
      const bindings = [...spec.bindings, limit - result.length, offset];
      const rows = this.statements.indexed(spec.sql, bindings) as ModelQueryRow[];
      result.push(...rows);
      if (result.length === limit) break;
    }
    return result;
  }

  count(model: CompiledModel, plan: ModelPlan, args: JsonObject) {
    if (modelOverlapFields(plan.where).length || modelMembershipRanges(plan.where, args)) {
      let total = 0;
      let after: SQLQueryBindings[] | undefined;
      for (;;) {
        const page = this.read(this.specs(model, plan, args, ["item"], [], after), 500);
        total += page.length;
        if (page.length < 500) return total;
        after = modelRowKeys(page.at(-1)!, 1);
      }
    }
    const where = modelWhereSql(model, plan.where, args, {
      parameters: plan.parameters,
      resolveSelection: this.resolveSelection,
    });
    const sql = `SELECT count(*) AS n FROM ${modelTable(model.id)} WHERE ${where.sql}`;
    const [row] = this.statements.indexed(sql, where.bindings) as { n: number }[];
    return row.n;
  }

  explain(spec: ModelQuerySpec, limit = 100, offset = 0) {
    return this.statements.explain(spec.sql, [...spec.bindings, limit, offset]);
  }
}
