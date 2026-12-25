import type { SQLQueryBindings } from "bun:sqlite";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { isModelFileField } from "./file-fields";
import { modelMemberTable } from "./membership-layout";
import type { ModelSelectionResolver } from "./relation-types";
import {
  modelNullRankSql,
  modelOrderValueSql,
  modelStringKey,
  modelTable,
  modelValueSql,
  modelValueTypeSql,
} from "./sql";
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
  private alias = 0;
  constructor(
    private readonly model: CompiledModel,
    private readonly args: JsonObject,
    private readonly options: {
      parameters?: NonNullable<ModelPlan["parameters"]>;
      resolveSelection?: ModelSelectionResolver;
      validate?: boolean;
    } = {},
    private readonly scope?: string,
    private readonly budget = { nodes: 0 },
  ) {}
  private column(sql: string) {
    return this.scope ? sql.replaceAll(/\bdata\b/g, `${this.scope}.data`) : sql;
  }
  private relation(node: Extract<ModelPredicate, { relation: string }>, depth: number) {
    const edge = this.model.relations?.[node.relation];
    if (!edge) throw new ReadModelError("model_input_invalid", "Unknown declared relation");
    if (edge.membership)
      throw new ReadModelError("model_input_invalid", "Link membership requires a maintained condition");
    let target = edge.target;
    let where = node.where;
    let args = this.args;
    if (node.selectionParameter) {
      const parameter = this.options.parameters?.[node.selectionParameter];
      if (parameter?.type !== "selection" || parameter.model !== target.name || node.where)
        throw new ReadModelError("model_input_invalid", "Invalid source-selection relation");
      if (!this.options.validate) {
        if (!this.options.resolveSelection)
          throw new ReadModelError("model_input_invalid", "Source selection is unavailable");
        const source = this.options.resolveSelection(this.args[node.selectionParameter], this.model, parameter);
        target = source.model;
        where = source.plan.where;
        args = source.args;
      }
    }
    const alias = `${this.scope ?? "r"}_${this.alias++}`;
    const child = new PredicateCompiler(target, args, this.options, alias, this.budget);
    const predicate = where ? child.visit(where, depth + 1) : "1";
    this.bindings.push(...child.bindings);
    const source = this.column(modelValueSql("h", edge.sourceField)).replaceAll(
      /(?<![.\w])data\b/g,
      `${this.scope ?? modelTable(this.model.id)}.data`,
    );
    const targetExpression = modelValueSql("h", edge.targetField).replaceAll(/\bdata\b/g, `${alias}.data`);
    const sourceType = modelValueTypeSql(edge.sourceField).replaceAll(
      /\bdata\b/g,
      `${this.scope ?? modelTable(this.model.id)}.data`,
    );
    const targetType = modelValueTypeSql(edge.targetField).replaceAll(/\bdata\b/g, `${alias}.data`);
    return `(${sourceType}='text' AND EXISTS(SELECT 1 FROM ${modelTable(target.id)} ${alias} WHERE ${targetExpression}=${source} AND ${targetType}='text' AND (${predicate})))`;
  }

  visit(node: ModelPredicate, depth = 0, negative = false): string {
    if (++this.budget.nodes > 256 || depth > 8)
      throw new ReadModelError("model_input_invalid", "Model predicate exceeds its bounds");
    if (!node || typeof node !== "object" || Array.isArray(node))
      throw new ReadModelError("model_input_invalid", "Invalid model predicate");
    if ("all" in node) return this.group(node.all, true, depth, negative);
    if ("any" in node) return this.group(node.any, false, depth, negative);
    if ("not" in node) return `(NOT (${this.visit(node.not, depth + 1, true)}))`;
    if ("relation" in node) return this.relation(node, depth);
    if (!("field" in node) || !Object.hasOwn(this.model.definition.fields, node.field))
      throw new ReadModelError("model_shape_unsupported", "This predicate needs an admitted indexed profile");
    if (
      this.scope &&
      (this.model.deferred?.has(node.field) || isModelFileField(this.model.definition.fields[node.field]))
    )
      throw new ReadModelError("model_shape_unsupported", "This related field needs its admitted indexed profile");
    if ((node.op === "overlaps" || node.op === "containsAll") && negative)
      throw new ReadModelError("model_shape_unsupported", "This family admits positive array overlap only");
    return this.local(node);
  }

  private group(children: readonly ModelPredicate[], all: boolean, depth: number, negative: boolean) {
    if (!Array.isArray(children)) throw new ReadModelError("model_input_invalid", "Invalid model predicate group");
    if (!children.length) return all ? "1" : "0";
    return `(${children.map((child) => this.visit(child, depth + 1, negative)).join(all ? " AND " : " OR ")})`;
  }

  private local(node: Extract<ModelPredicate, { field: string }>) {
    const field = node.field;
    if (node.op === "missing") return `${this.column(modelValueTypeSql(field))} IS NULL`;
    if (node.op === "empty" || node.op === "notEmpty") {
      const empty = this.column(
        `(${modelValueTypeSql(field)} IS NULL OR ${modelValueTypeSql(field)}='null' OR ${modelValueSql("h", field)}=?)`,
      );
      this.bindings.push(modelHash(""));
      return node.op === "empty" ? empty : `(NOT ${empty})`;
    }
    if (!("value" in node)) throw new ReadModelError("model_input_invalid", "Invalid scalar predicate");
    const value = input(node.value, this.args);
    if (node.op === "containsAll") {
      if (!this.options.validate)
        throw new ReadModelError("model_shape_unsupported", "Array intersections require a driving posting range");
      if (!Array.isArray(value) || !value.length)
        throw new ReadModelError("model_input_invalid", "Select at least one member");
      return this.overlaps(field, value);
    }
    if (node.op === "overlaps") return this.overlaps(field, value);
    if (node.op === "in" || node.op === "notIn") return this.membership(field, node.op, value);
    return this.compare(field, node.op, scalar(this.model, field, value));
  }

  private overlaps(field: string, value: Json) {
    if (
      this.model.definition.fields[field].type !== "array" ||
      !Array.isArray(value) ||
      value.some((entry) => typeof entry !== "string")
    )
      throw new ReadModelError("model_input_invalid", "Overlap requires an array field and string references");
    if (!value.length || this.options.validate) return "0";
    if (!this.model.members?.includes(field)) throw new ReadModelError("model_not_ready");
    const alias = `member_${this.alias++}`;
    this.bindings.push(this.model.id, field, ...value.map(modelHash));
    return `EXISTS(SELECT 1 FROM ${modelMemberTable(this.model.id)} ${alias}
      JOIN rm_member_heads head_${alias} ON head_${alias}.model=? AND head_${alias}.item=${alias}.item AND head_${alias}.attempt=${alias}.attempt
      WHERE ${alias}.field=? AND ${alias}.token IN (${value.map(() => "?").join(",")}) AND ${alias}.item=${modelTable(this.model.id)}.item)`;
  }

  private membership(field: string, operation: "in" | "notIn", value: Json) {
    if (!Array.isArray(value)) throw new ReadModelError("model_input_invalid", "Membership input must be an array");
    if (!value.length) return operation === "in" ? "0" : "1";
    for (const entry of value) this.bindings.push(modelHash(scalar(this.model, field, entry)));
    return `${this.column(modelValueSql("h", field))} ${operation === "in" ? "IN" : "NOT IN"} (${value.map(() => "?").join(",")})`;
  }

  private compare(field: string, operation: string, value: Json) {
    if (operation === "eq" || operation === "ne") {
      this.bindings.push(modelHash(value));
      return `${this.column(modelValueSql("h", field))} ${operation === "eq" ? "=" : "<>"} ?`;
    }
    const comparison = { gt: ">", gte: ">=", lt: "<", lte: "<=" }[operation];
    if (!comparison) throw new ReadModelError("model_shape_unsupported");
    if (value === null) return "0";
    const string = this.model.definition.fields[field].type === "string";
    this.bindings.push(string ? modelStringKey(String(value)) : (value as SQLQueryBindings));
    return this.column(`(${modelNullRankSql(field)}=0 AND ${modelOrderValueSql(this.model, field)} ${comparison} ?)`);
  }
}

export const modelWhereSql = (
  model: CompiledModel,
  predicate?: ModelPredicate,
  args: JsonObject = {},
  options: {
    parameters?: NonNullable<ModelPlan["parameters"]>;
    resolveSelection?: ModelSelectionResolver;
    validate?: boolean;
  } = {},
) => {
  const compiler = new PredicateCompiler(model, args, options);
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
    if (descriptor.type === "selection") representatives[name] = "";
    else if (descriptor.type === "strings") representatives[name] = [""];
    else if (descriptor.type === "string") representatives[name] = "";
    else representatives[name] = descriptor.type === "number" ? 0 : false;
  }
  modelWhereSql(model, predicate, representatives, { parameters, validate: true });
};
