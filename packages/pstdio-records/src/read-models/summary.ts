import type { SQLQueryBindings } from "bun:sqlite";
import { createHash } from "node:crypto";
import { createDecimalSum } from "pstdio-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { modelWhereSql } from "./predicate";
import { type ModelQuery, type ModelQueryRow, modelRowKeys } from "./query";
import { modelOrderColumns, modelStringFromKey, modelValueSql } from "./sql";
import type { CompiledModel, ModelOrder, ModelPlan, ModelSummaryDefinition } from "./types";
import { modelHash } from "./values";

const yieldTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const CHUNK = 500;
type Metrics = NonNullable<ModelSummaryDefinition["metrics"]>;

const metricAccumulator = (definition: Metrics) => {
  const entries = Object.entries(definition);
  const values: Record<string, number | null> = Object.fromEntries(entries.map(([name]) => [name, null]));
  const sums = new Map(
    entries.filter(([, recipe]) => recipe.operation === "sum").map(([name]) => [name, createDecimalSum()]),
  );
  return {
    add(row: ModelQueryRow) {
      entries.forEach(([name, recipe], index) => {
        const value = row[`m${index}`];
        if (typeof value !== "number" || !Number.isFinite(value)) return;
        if (recipe.operation === "sum") sums.get(name)!.add(value);
        else if (values[name] === null) values[name] = value;
        else if (recipe.operation === "min") values[name] = Math.min(values[name], value);
        else values[name] = Math.max(values[name], value);
      });
    },
    value() {
      return Object.fromEntries(
        entries.map(([name, recipe]) => [name, recipe.operation === "sum" ? sums.get(name)!.value() : values[name]]),
      );
    },
  };
};

/** Reductions stream only declared covering metadata, yielding and rechecking the read between chunks. */
export class ModelSummary {
  constructor(private readonly query: ModelQuery) {}

  private async stream(
    model: CompiledModel,
    plan: ModelPlan,
    args: JsonObject,
    columns: string[],
    order: ModelOrder[],
    check: () => void,
    consume: (row: ModelQueryRow) => void,
    columnBindings: readonly SQLQueryBindings[] = [],
  ) {
    let after: SQLQueryBindings[] | undefined;
    const keyCount = modelOrderColumns(model, order).length;
    for (;;) {
      check();
      const rows = this.query.read(this.query.specs(model, plan, args, columns, order, after, columnBindings), CHUNK);
      rows.forEach(consume);
      check();
      if (rows.length < CHUNK) return;
      after = modelRowKeys(rows.at(-1)!, keyCount);
      await yieldTurn();
    }
  }

  async reduce(
    model: CompiledModel,
    plan: ModelPlan,
    args: JsonObject,
    definition: ModelSummaryDefinition,
    check: () => void,
    selectionFingerprint: string,
  ) {
    const fields = definition.groupBy ?? [];
    const metricEntries = Object.entries(definition.metrics ?? {});
    const order: ModelOrder[] = fields.map((field) => ({ field, direction: "asc" }));
    const columnBindings: SQLQueryBindings[] = [];
    const columns = [
      "item",
      ...fields.map(
        (field, index) =>
          `${modelValueSql(model.definition.fields[field].type === "string" ? "o" : "v", field)} AS g${index}`,
      ),
      ...metricEntries.map(([, metric], index) => {
        if (!metric.when) return `${modelValueSql("v", metric.field)} AS m${index}`;
        const where = modelWhereSql(model, metric.when);
        columnBindings.push(...where.bindings);
        return `CASE WHEN ${where.sql} THEN ${modelValueSql("v", metric.field)} END AS m${index}`;
      }),
    ];
    const total = metricAccumulator(definition.metrics ?? {});
    const groups: { values: Json[]; count: number; metrics: Record<string, number | null> }[] = [];
    let current:
      | { key: string; values: Json[]; count: number; accumulator: ReturnType<typeof metricAccumulator> }
      | undefined;
    let count = 0;
    const finishGroup = () => {
      if (current) groups.push({ values: current.values, count: current.count, metrics: current.accumulator.value() });
    };
    await this.stream(
      model,
      plan,
      args,
      columns,
      order,
      check,
      (row) => {
        count++;
        total.add(row);
        if (!fields.length) return;
        const values = fields.map((field, index) => {
          const value = row[`g${index}`];
          if (value === null) return null;
          if (model.definition.fields[field].type === "string") return modelStringFromKey(value as string);
          return model.definition.fields[field].type === "boolean" ? Boolean(value) : (value as Json);
        });
        const key = modelHash(values);
        if (current?.key !== key) {
          finishGroup();
          if (groups.length >= 500)
            throw new ReadModelError("model_input_invalid", "Summary has more than 500 groups; narrow its selection");
          current = { key, values, count: 0, accumulator: metricAccumulator(definition.metrics ?? {}) };
        }
        current.count++;
        current.accumulator.add(row);
      },
      columnBindings,
    );
    finishGroup();
    const fingerprint = definition.fingerprint
      ? await this.fingerprint(model, plan, args, definition.fingerprint, check, selectionFingerprint)
      : undefined;
    return { count, metrics: total.value(), groups, ...(fingerprint ? { fingerprint } : {}) };
  }

  private async fingerprint(
    model: CompiledModel,
    plan: ModelPlan,
    args: JsonObject,
    fields: readonly string[],
    check: () => void,
    selectionFingerprint: string,
  ) {
    const hash = createHash("sha256").update(
      JSON.stringify(["records-read-model-digest-v1", selectionFingerprint, fields]),
    );
    const columns = ["item", ...fields.map((field, index) => `${modelValueSql("h", field)} AS h${index}`)];
    await this.stream(model, plan, args, columns, [], check, (row) => {
      hash.update(JSON.stringify([row.item, ...fields.map((_, index) => row[`h${index}`])]));
      hash.update("\n");
    });
    return hash.digest("hex");
  }
}
