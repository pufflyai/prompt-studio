import type { SQLQueryBindings } from "bun:sqlite";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { modelStringKey, modelValueSql, modelValueTypeSql } from "./sql";
import type { CompiledModel, ModelInput, ModelPlan, ModelPredicate } from "./types";
import { modelHash } from "./values";

const input = (value: ModelInput, args: JsonObject) => {
  if (value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "parameter")) {
    if (typeof value.parameter !== "string" || Object.keys(value).length !== 1 || !Object.hasOwn(args, value.parameter))
      throw new ReadModelError("model_input_invalid", "Missing declared plan parameter");
    return args[value.parameter];
  }
  return value;
};
const scalar = (model: CompiledModel, field: string, value: Json) => {
  const type = model.definition.fields[field]?.type;
  if (!type) throw new ReadModelError("model_input_invalid", "Unknown predicate field");
  if (value !== null && typeof value !== type)
    throw new ReadModelError("model_input_invalid", "Predicate value does not match the projected type");
  return value;
};

class PredicateCompiler {
  readonly bindings: SQLQueryBindings[] = [];
  private nodes = 0;
  constructor(
    private readonly model: CompiledModel,
    private readonly args: JsonObject,
  ) {}

  visit(node: ModelPredicate, depth = 0): string {
    if (++this.nodes > 256 || depth > 8)
      throw new ReadModelError("model_input_invalid", "Model predicate exceeds its bounds");
    if (!node || typeof node !== "object" || Array.isArray(node))
      throw new ReadModelError("model_input_invalid", "Invalid model predicate");
    if ("all" in node) return this.group(node.all, true, depth);
    if ("any" in node) return this.group(node.any, false, depth);
    if ("not" in node) return `(NOT (${this.visit(node.not, depth + 1)}))`;
    if (!("field" in node) || !Object.hasOwn(this.model.definition.fields, node.field))
      throw new ReadModelError("model_shape_unsupported", "This predicate needs an admitted indexed profile");
    return this.local(node);
  }

  private group(children: readonly ModelPredicate[], all: boolean, depth: number) {
    if (!Array.isArray(children)) throw new ReadModelError("model_input_invalid", "Invalid model predicate group");
    if (!children.length) return all ? "1" : "0";
    return `(${children.map((child) => this.visit(child, depth + 1)).join(all ? " AND " : " OR ")})`;
  }

  private local(node: Extract<ModelPredicate, { field: string }>) {
    const field = node.field;
    if (node.op === "missing") return `${modelValueTypeSql(field)} IS NULL`;
    if (node.op === "empty" || node.op === "notEmpty") {
      const empty = `(${modelValueTypeSql(field)} IS NULL OR ${modelValueTypeSql(field)}='null' OR ${modelValueSql("h", field)}=?)`;
      this.bindings.push(modelHash(""));
      return node.op === "empty" ? empty : `(NOT ${empty})`;
    }
    if (!("value" in node)) throw new ReadModelError("model_input_invalid", "Invalid scalar predicate");
    const value = input(node.value, this.args);
    if (node.op === "in" || node.op === "notIn") return this.membership(field, node.op, value);
    return this.compare(field, node.op, scalar(this.model, field, value));
  }

  private membership(field: string, operation: "in" | "notIn", value: Json) {
    if (!Array.isArray(value)) throw new ReadModelError("model_input_invalid", "Membership input must be an array");
    if (!value.length) return operation === "in" ? "0" : "1";
    for (const entry of value) this.bindings.push(modelHash(scalar(this.model, field, entry)));
    return `${modelValueSql("h", field)} ${operation === "in" ? "IN" : "NOT IN"} (${value.map(() => "?").join(",")})`;
  }

  private compare(field: string, operation: string, value: Json) {
    if (operation === "eq" || operation === "ne") {
      this.bindings.push(modelHash(value));
      return `${modelValueSql("h", field)} ${operation === "eq" ? "=" : "<>"} ?`;
    }
    const comparison = { gt: ">", gte: ">=", lt: "<", lte: "<=" }[operation];
    if (!comparison) throw new ReadModelError("model_shape_unsupported");
    if (value === null) return "0";
    const string = this.model.definition.fields[field].type === "string";
    this.bindings.push(string ? modelStringKey(String(value)) : (value as SQLQueryBindings));
    return `(${modelValueTypeSql(field)} IS NOT NULL AND ${modelValueTypeSql(field)}<>'null' AND ${modelValueSql(string ? "o" : "v", field)} ${comparison} ?)`;
  }
}

export const modelWhereSql = (model: CompiledModel, predicate?: ModelPredicate, args: JsonObject = {}) => {
  const compiler = new PredicateCompiler(model, args);
  return { sql: predicate ? compiler.visit(predicate) : "1", bindings: compiler.bindings };
};

/** Use typed representatives to validate every static branch before any derived storage is admitted. */
export const validateModelPredicate = (
  model: CompiledModel,
  predicate: ModelPredicate | undefined,
  parameters: NonNullable<ModelPlan["parameters"]>,
) => {
  const representatives: JsonObject = Object.create(null);
  for (const [name, descriptor] of Object.entries(parameters)) {
    if (descriptor.type === "strings") representatives[name] = [""];
    else if (descriptor.type === "string") representatives[name] = "";
    else representatives[name] = descriptor.type === "number" ? 0 : false;
  }
  modelWhereSql(model, predicate, representatives);
};
