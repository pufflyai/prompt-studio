import { compareQueryStrings } from "pst-sync-contracts";
import type { Json } from "../core/types";
import { ReadModelError } from "./errors";
import type { ModelRelatedTest } from "./relation-types";
import type { ModelField, ModelPredicate } from "./types";
import { modelHash } from "./values";

const orderedCondition = (operation: string, actual: Json | undefined, expected: Json) => {
  if (actual == null || expected == null || typeof actual !== typeof expected) return false;
  if (typeof actual === "string" && typeof expected === "string") {
    actual = compareQueryStrings(actual, expected);
    expected = 0;
  }
  if (operation === "gt") return actual > expected;
  if (operation === "gte") return actual >= expected;
  if (operation === "lt") return actual < expected;
  return actual <= expected;
};

const scalarCondition = (node: Extract<ModelPredicate, { field: string }>, actual: Json | undefined) => {
  if (node.op === "missing") return actual === undefined;
  if (node.op === "empty" || node.op === "notEmpty") {
    const empty = actual === undefined || actual === null || actual === "";
    return node.op === "empty" ? empty : !empty;
  }
  if (!("value" in node)) throw new ReadModelError("model_input_invalid", "Invalid scalar condition");
  const expected = node.value;
  if (expected && typeof expected === "object" && !Array.isArray(expected) && "parameter" in expected)
    throw new ReadModelError("model_input_invalid", "A maintained condition cannot depend on query arguments");
  if (node.op === "eq" || node.op === "ne") {
    const same = modelHash(actual ?? null) === modelHash(expected);
    return node.op === "eq" ? same : !same;
  }
  if (node.op === "in" || node.op === "notIn") {
    if (!Array.isArray(expected)) throw new ReadModelError("model_input_invalid");
    const found = expected.some((part) => modelHash(actual ?? null) === modelHash(part));
    return node.op === "in" ? found : !found;
  }
  return orderedCondition(node.op, actual, expected);
};

/** Pure, declaration-owned scalar conditions; related reads are prepared by the storage owner. */
export const modelCondition = (
  node: ModelPredicate,
  resolve: (field: string) => Json | undefined,
  related?: ModelRelatedTest,
): boolean => {
  if ("all" in node) return node.all.every((child) => modelCondition(child, resolve, related));
  if ("any" in node) return node.any.some((child) => modelCondition(child, resolve, related));
  if ("not" in node) return !modelCondition(node.not, resolve, related);
  if ("relation" in node) {
    if (!related) throw new ReadModelError("model_not_ready", "Related metadata is not prepared");
    return related(node, resolve);
  }
  if ("test" in node) throw new ReadModelError("model_input_invalid", "A pair test needs its canonical value scope");
  return scalarCondition(node, resolve(node.field));
};

export const conditionRelations = (predicate: ModelPredicate): Extract<ModelPredicate, { relation: string }>[] => {
  if ("all" in predicate || "any" in predicate)
    return ("all" in predicate ? predicate.all : predicate.any).flatMap(conditionRelations);
  if ("not" in predicate) return conditionRelations(predicate.not);
  return "relation" in predicate ? [predicate] : [];
};

export const conditionDependencies = (field: ModelField, names: ReadonlySet<string>) => {
  const found = new Set<string>();
  if (field.derive?.kind !== "condition") return found;
  if (!["string", "number", "boolean"].includes(field.type))
    throw new ReadModelError("model_input_invalid", "Conditions have scalar literal results");
  const value = (part: Json) => {
    if (part !== null && (typeof part !== field.type || (typeof part === "number" && !Number.isFinite(part))))
      throw new ReadModelError("model_input_invalid", "Condition literal has the wrong type");
  };
  const visit = (node: ModelPredicate) => {
    if ("all" in node || "any" in node) ("all" in node ? node.all : node.any).forEach(visit);
    else if ("not" in node) visit(node.not);
    else if ("field" in node) {
      if (!names.has(node.field)) throw new ReadModelError("model_input_invalid", "Unknown condition field");
      found.add(node.field);
      if (
        "value" in node &&
        node.value &&
        typeof node.value === "object" &&
        !Array.isArray(node.value) &&
        "parameter" in node.value
      )
        throw new ReadModelError("model_input_invalid", "Conditions cannot capture query parameters");
    } else if ("test" in node) throw new ReadModelError("model_input_invalid", "A pair test needs its relation");
  };
  for (const entry of field.derive.cases) {
    value(entry.value);
    visit(entry.when);
  }
  value(field.derive.otherwise);
  return found;
};
