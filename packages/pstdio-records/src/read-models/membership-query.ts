import type { SQLQueryBindings } from "bun:sqlite";
import type { JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { memberColumns, modelMemberTable } from "./membership-layout";
import { modelWhereSql } from "./predicate";
import type { ModelQuerySpec } from "./query";
import type { ModelSelectionResolver } from "./relation-types";
import { modelFixedNullRanks, modelOrderColumns, modelTable } from "./sql";
import type { CompiledModel, ModelOrder, ModelPlan, ModelPredicate } from "./types";
import { modelHash } from "./values";

const driver = (where?: ModelPredicate): Extract<ModelPredicate, { field: string }> | undefined => {
  if (!where) return;
  if ("all" in where) return where.all.map(driver).find(Boolean);
  return "field" in where && (where.op === "overlaps" || where.op === "containsAll") ? where : undefined;
};
const without = (where: ModelPredicate | undefined, target: ModelPredicate): ModelPredicate | undefined => {
  if (where === target) return;
  if (where && "all" in where) {
    const all = where.all.flatMap((child) => {
      const rest = without(child, target);
      return rest ? [rest] : [];
    });
    return all.length ? { all } : undefined;
  }
  return where;
};

/** The token range drives order; joined heads and row PKs validate the current physical publication. */
export const modelMemberQuerySpecs = (
  model: CompiledModel,
  plan: ModelPlan,
  args: JsonObject,
  columns: readonly string[],
  order: readonly ModelOrder[],
  after: readonly SQLQueryBindings[] | undefined,
  resolveSelection: ModelSelectionResolver | undefined,
  columnBindings: readonly SQLQueryBindings[],
): ModelQuerySpec[] | undefined => {
  const member = driver(plan.where);
  if (!member) return;
  if (!model.members?.includes(member.field) || !("value" in member))
    throw new ReadModelError("model_not_ready", "Array membership needs its prepared posting layout");
  const input = member.value;
  const refs =
    input && typeof input === "object" && !Array.isArray(input) && "parameter" in input
      ? args[String(input.parameter)]
      : input;
  if (
    !Array.isArray(refs) ||
    !refs.length ||
    refs.some((ref) => typeof ref !== "string") ||
    (member.op === "overlaps" && refs.length !== 1)
  )
    throw new ReadModelError("model_input_invalid", "A posting range needs declared string members");
  const [first, ...rest] = [...new Set(refs.map(modelHash))];
  // The range supplies order. Check other tokens at the very same item and publication attempt.
  const intersection = rest.length
    ? ` AND (SELECT count(*) FROM ${modelMemberTable(model.id)} required
  WHERE required.field=m.field AND required.token IN (${rest.map(() => "?").join(",")})
    AND required.item=m.item AND required.attempt=m.attempt)=?`
    : "";
  const where = modelWhereSql(model, without(plan.where, member), args, {
    parameters: plan.parameters,
    resolveSelection,
  });
  const rows = modelTable(model.id);
  const keys = modelOrderColumns(model, order);
  const fixed = new Set(modelFixedNullRanks(plan.where, args));
  const selected = [
    ...columns.map((column) => memberColumns(column, rows)),
    ...keys.map((key, index) => `${memberColumns(key.sql, "m")} AS k${index}`),
  ].join(",");
  const root = `SELECT ${selected} FROM ${modelMemberTable(model.id)} m
    JOIN rm_member_heads h ON h.model=? AND h.item=m.item AND h.attempt=m.attempt
    JOIN ${rows} ON ${rows}.item=m.item
    WHERE m.field=? AND m.token=? AND (${memberColumns(where.sql, "m")})${intersection}`;
  const bindings = [
    ...columnBindings,
    model.id,
    member.field,
    first,
    ...where.bindings,
    ...rest,
    ...(rest.length ? [rest.length] : []),
  ];
  const suffix = (start: number) =>
    keys
      .slice(start)
      .filter((key) => !fixed.has(key.sql))
      .map((key) => `${memberColumns(key.sql, "m")} ${key.direction}`)
      .join(",");
  if (!after) return [{ sql: `${root} ORDER BY ${suffix(0)} LIMIT ? OFFSET ?`, bindings }];
  if (after.length !== keys.length || after.some((value) => typeof value !== "string" && typeof value !== "number"))
    throw new ReadModelError("model_input_invalid", "Invalid membership cursor tuple");
  return keys
    .map((key, index) => {
      const equality = keys.slice(0, index).map((prior) => `${memberColumns(prior.sql, "m")}=?`);
      const compare = key.direction === "asc" ? ">" : "<";
      const range = [...equality, `${memberColumns(key.sql, "m")}${compare}?`].join(" AND ");
      return {
        sql: `${root} AND ${range} ORDER BY ${suffix(index)} LIMIT ? OFFSET ?`,
        bindings: [...bindings, ...after.slice(0, index + 1)],
      };
    })
    .reverse();
};
