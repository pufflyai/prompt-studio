import { validateStorageExpression, validateStorageExpressionResult } from "pst-sync-contracts";
import { modelName } from "./admission";
import { ReadModelError } from "./errors";
import { isModelFileField } from "./file-fields";
import { modelWhereSql } from "./predicate";
import { conditionRelations } from "./relation-condition";
import type { CompiledRelation, ModelRelation } from "./relation-types";
import type { CompiledModel, ModelPredicate } from "./types";

const invalid = (message: string): never => {
  throw new ReadModelError("model_input_invalid", message);
};
const scalarWhere = (model: CompiledModel, node: Extract<ModelPredicate, { field: string }>) => {
  const field = model.definition.fields[node.field];
  if (!field || isModelFileField(field)) invalid("Related predicates need declared scalar metadata");
  if (
    "value" in node &&
    node.value &&
    typeof node.value === "object" &&
    !Array.isArray(node.value) &&
    "parameter" in node.value
  )
    invalid("Maintained conditions cannot depend on query parameters");
  modelWhereSql(model, node);
};
const pairTest = (node: Extract<ModelPredicate, { test: unknown }>, pair: boolean) => {
  if (!pair) invalid("Raw tests are restricted to canonical pairs");
  validateStorageExpression(
    node.test,
    () => invalid("Pair tests use fixed raw value scopes"),
    new Set(["value", "parentValue"]),
  );
  validateStorageExpressionResult(node.test, "boolean");
};
const validateWhere = (model: CompiledModel, node: ModelPredicate, pair: boolean, depth = 0, related = false) => {
  if (depth > 8) invalid("Related condition exceeds its depth");
  if ("all" in node || "any" in node) {
    for (const child of "all" in node ? node.all : node.any) validateWhere(model, child, pair, depth + 1, related);
  } else if ("not" in node) validateWhere(model, node.not, pair, depth + 1, related);
  else if ("test" in node) pairTest(node, pair);
  else if ("relation" in node) {
    const relation = model.relations?.[node.relation];
    if (!relation || node.selectionParameter || related)
      invalid("Maintained relations use their declared target metadata flags");
    if (node.where) validateWhere(relation!.target, node.where, !!relation!.canonical, depth + 1, true);
  } else scalarWhere(model, node);
};
const scalarKey = (model: CompiledModel, name: string) => {
  const field = model.definition.fields[name];
  return field && field.type === "string" && !isModelFileField(field) && !model.deferred?.has(name);
};
const compileEdge = (
  source: CompiledModel,
  edge: ModelRelation,
  models: Readonly<Record<string, CompiledModel>>,
): CompiledRelation => {
  const target = models[edge.model];
  if (!target || edge.on.length !== 1) invalid("A relation needs one declared field pair");
  const { sourceField, targetField, op } = edge.on[0];
  if (op === "contains" || op === "containedBy") {
    const [set, field, scalar, key] =
      op === "contains"
        ? ([source, sourceField, target, targetField] as const)
        : ([target, targetField, source, sourceField] as const);
    if (set.definition.fields[field]?.type !== "array" || set.deferred?.has(field) || !scalarKey(scalar, key))
      invalid("Membership relations need a current string key and array");
    set.members = [...new Set([...(set.members ?? []), field])];
    return { target, sourceField, targetField, membership: op };
  }
  if (op !== undefined && op !== "eq") invalid("Unsupported relation operator");
  if (!scalarKey(source, sourceField) || !scalarKey(target, targetField))
    invalid("Related keys require current scalar identity fields");
  const recipe = target.definition.fields[targetField].derive;
  if (recipe?.kind === "itemKey") {
    if (target.definition.kinds.length !== 1) invalid("A canonical target needs one declared kind");
    return {
      target,
      sourceField,
      targetField,
      canonical: { codec: recipe.codec, prefix: recipe.prefix, kind: target.definition.kinds[0] },
    };
  }
  return { target, sourceField, targetField };
};
const conditions = (model: CompiledModel) =>
  Object.entries(model.definition.fields).filter((entry) => entry[1].derive?.kind === "condition");
const maintainedEdges = (model: CompiledModel) =>
  Object.values(model.definition.fields).flatMap((field): { relation: string }[] => {
    if (field.lookup) return [field.lookup];
    return field.derive?.kind === "condition"
      ? field.derive.cases.flatMap((entry) => conditionRelations(entry.when))
      : [];
  });
const propagateDeferred = (model: CompiledModel, deferred: Set<string>) => {
  let changed = true;
  while (changed) {
    changed = false;
    for (const field of model.fields) {
      if (deferred.has(field) || model.definition.fields[field].derive?.kind === "date") continue;
      if ([...(model.dependencies?.get(field) ?? [])].some((dependency) => deferred.has(dependency))) {
        deferred.add(field);
        changed = true;
      }
    }
  }
};

const classifyFields = (model: CompiledModel) => {
  const paired = new Set<string>();
  for (const [name, field] of conditions(model)) {
    if (field.derive?.kind !== "condition") continue;
    for (const entry of field.derive.cases) validateWhere(model, entry.when, false);
    const edges = field.derive.cases.flatMap((entry) => conditionRelations(entry.when));
    for (const node of edges)
      (model.dependencies?.get(name) as Set<string> | undefined)?.add(model.relations![node.relation].sourceField);
    if (edges.every((node) => model.relations![node.relation].canonical)) paired.add(name);
  }
  for (const [name, field] of Object.entries(model.definition.fields)) {
    if (!field.lookup) continue;
    const edge = model.relations?.[field.lookup.relation];
    const target = edge?.target.definition.fields[field.lookup.field];
    if (
      !edge?.canonical ||
      !target ||
      target.type !== field.type ||
      isModelFileField(target) ||
      target.lookup ||
      target.derive?.kind === "condition" ||
      edge.target.deferred?.has(field.lookup.field)
    )
      return invalid("A lookup needs a canonical relation and matching local scalar metadata");
    (model.dependencies?.get(name) as Set<string>).add(edge.sourceField);
    paired.add(name);
  }
  model.paired = paired;
  const deferred = model.deferred as Set<string>;
  for (const field of paired) deferred.delete(field);
  propagateDeferred(model, deferred);
};

/** Fixed same-bundle edges; canonical targets are addressed by their declared reversible key. */
export const compileModelRelations = (models: Readonly<Record<string, CompiledModel>>) => {
  for (const model of Object.values(models))
    model.relations = Object.fromEntries(
      Object.entries(model.definition.relations ?? {}).map(([name, edge]) => {
        modelName(name);
        return [name, compileEdge(model, edge, models)];
      }),
    );
  relationBuildOrder(models).forEach(classifyFields);
};

export const relationBuildOrder = (models: Readonly<Record<string, CompiledModel>>) => {
  const ordered: CompiledModel[] = [];
  const done = new Set<string>();
  const active = new Set<string>();
  const visit = (model: CompiledModel) => {
    if (done.has(model.id)) return;
    if (active.has(model.id)) invalid("Maintained relation conditions have a dependency cycle");
    active.add(model.id);
    for (const edge of maintainedEdges(model)) {
      const target = model.relations?.[edge.relation]?.target;
      if (!target) invalid("Unknown maintained relation");
      visit(target!);
    }
    active.delete(model.id);
    done.add(model.id);
    ordered.push(model);
  };
  Object.values(models).forEach(visit);
  return ordered;
};
