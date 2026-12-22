import { evaluateStorageExpression } from "pst-sync-contracts";
import type { JsonObject } from "../core/types";
import { visibleJson } from "../store/document-storage";
import { ReadModelError } from "./errors";
import { modelWhereSql } from "./predicate";
import { ModelProjectionFailure } from "./projection-error";
import { conditionRelations, modelCondition } from "./relation-condition";
import { modelItemComponent } from "./relation-keys";
import { memberRows } from "./relation-members";
import type { CompiledRelation, ModelSource, ModelSourceRead } from "./relation-types";
import { modelPredicateFields, modelTable, modelValueSql } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel, ModelPredicate } from "./types";
import { modelHash } from "./values";

export const modelSourceRead =
  (statements: ModelStatements): ModelSourceRead =>
  (id) =>
    statements.get(`SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE id=?`).get(id) as ModelSource | null;

export const modelRelationNodes = (
  model: CompiledModel,
  selected: readonly string[] = model.fields.filter((field) => !model.deferred?.has(field)),
) =>
  selected.flatMap((field): Extract<ModelPredicate, { relation: string }>[] => {
    const { lookup, derive: recipe } = model.definition.fields[field];
    if (lookup) return [lookup];
    return recipe?.kind === "condition" ? recipe.cases.flatMap((entry) => conditionRelations(entry.when)) : [];
  });

const pairTest = (node: ModelPredicate, fields: JsonObject, value: JsonObject, parentValue: JsonObject): boolean => {
  if ("all" in node || "any" in node) {
    const children = "all" in node ? node.all : node.any;
    return "all" in node
      ? children.every((child) => pairTest(child, fields, value, parentValue))
      : children.some((child) => pairTest(child, fields, value, parentValue));
  }
  if ("not" in node) return !pairTest(node.not, fields, value, parentValue);
  if ("test" in node) return evaluateStorageExpression(node.test, () => undefined, { value, parentValue }) === true;
  return modelCondition(node, (field) => fields[field]);
};

export const modelPairSource = (relation: CompiledRelation, key: unknown, read: ModelSourceRead) => {
  if (!relation.canonical || typeof key !== "string") return null;
  const source = read(relation.canonical.prefix + modelItemComponent(key, relation.canonical.codec));
  return source && !source.vdel && source.kind === relation.canonical.kind ? source : null;
};

const relatedMatch = (
  statements: ModelStatements,
  relation: CompiledRelation,
  key: unknown,
  predicate?: ModelPredicate,
) => {
  const { target, targetField, membership } = relation;
  const state = statements.get("SELECT ready FROM rm_models WHERE id=?").get(target.id) as { ready: number } | null;
  if (!state?.ready) throw new ReadModelError("model_not_ready", "Related metadata is being prepared");
  const where = modelWhereSql(target, predicate);
  if (membership === "containedBy") {
    const sql = `SELECT 1 ${memberRows(target.id)} AND (${where.sql}) LIMIT 1`;
    return (
      typeof key === "string" &&
      !!statements.indexed(sql, [target.id, targetField, modelHash(key), ...where.bindings]).length
    );
  }
  const sql = `SELECT 1 FROM ${modelTable(target.id)} WHERE ${modelValueSql("h", targetField)}=? AND (${where.sql}) LIMIT 1`;
  const matches = (value: unknown) =>
    typeof value === "string" && !!statements.indexed(sql, [modelHash(value), ...where.bindings]).length;
  return membership === "contains" ? Array.isArray(key) && key.some(matches) : matches(key);
};

/** Decode/read related sources before entering the pure projection-error boundary. */
export const projectModelSource = (
  model: CompiledModel,
  source: ModelSource,
  statements: ModelStatements,
  selected?: readonly string[],
  read = modelSourceRead(statements),
) => {
  const value = typeof source.val === "string" ? (JSON.parse(source.val) as JsonObject) : source.val;
  const nodes = modelRelationNodes(model, selected);
  const keys = [...new Set(nodes.map((node) => model.relations![node.relation].sourceField))];
  let local: JsonObject;
  try {
    local = model.extract(value, keys, source);
  } catch (error) {
    throw new ModelProjectionFailure(source.id, error);
  }
  const prepared = new Map<ModelPredicate, { source: ModelSource; value: JsonObject } | boolean>();
  for (const node of nodes) {
    const relation = model.relations![node.relation];
    const key = local[relation.sourceField];
    if (relation.canonical) {
      const target = modelPairSource(relation, key, read);
      prepared.set(
        node,
        target
          ? {
              source: target,
              value: typeof target.val === "string" ? (JSON.parse(target.val) as JsonObject) : target.val,
            }
          : false,
      );
    } else {
      prepared.set(node, relatedMatch(statements, relation, key, node.where));
    }
  }
  try {
    return model.extract(
      value,
      selected,
      source,
      (node) => {
        const captured = prepared.get(node);
        if (typeof captured === "boolean") return captured;
        if (!captured) return false;
        const relation = model.relations![node.relation];
        const fields = relation.target.extract(captured.value, modelPredicateFields(node.where), captured.source);
        return !node.where || pairTest(node.where, fields, captured.value, value);
      },
      (lookup) => {
        const captured = prepared.get(lookup);
        if (!captured || typeof captured === "boolean") return undefined;
        const target = model.relations![lookup.relation].target;
        return target.extract(captured.value, [lookup.field], captured.source)[lookup.field];
      },
    );
  } catch (error) {
    throw new ModelProjectionFailure(source.id, error);
  }
};

/** Auxiliary dependency stamps are checked in addition to the ordinary visible source clock. */
export const modelRelationWitness = (model: CompiledModel, statements: ModelStatements) => {
  const targets = new Set(modelRelationNodes(model).map((node) => model.relations![node.relation].target.id));
  return [...targets].sort().map((id) => {
    const state = statements.get("SELECT ready,stamp FROM rm_models WHERE id=?").get(id) as {
      ready: number;
      stamp: number;
    } | null;
    if (!state?.ready) throw new ReadModelError("model_not_ready", "Related metadata is being prepared");
    return { id, stamp: state.stamp };
  });
};
export const validateRelationWitness = (
  witness: readonly { id: string; stamp: number }[],
  statements: ModelStatements,
) => {
  for (const expected of witness) {
    const state = statements.get("SELECT ready,stamp FROM rm_models WHERE id=?").get(expected.id) as {
      ready: number;
      stamp: number;
    } | null;
    if (!state?.ready || state.stamp !== expected.stamp) return false;
  }
  return true;
};

/** Only declaration identities enter profile keys, never runtime predicate/selection arguments. */
export const modelPredicateTargets = (model: CompiledModel, node?: ModelPredicate): string[] => {
  if (!node) return [];
  if ("all" in node || "any" in node)
    return ("all" in node ? node.all : node.any).flatMap((child) => modelPredicateTargets(model, child));
  if ("not" in node) return modelPredicateTargets(model, node.not);
  if (!("relation" in node)) return [];
  const relation = model.relations?.[node.relation];
  if (!relation) throw new ReadModelError("model_input_invalid", "Unknown declared relation");
  return [relation.target.id, ...modelPredicateTargets(relation.target, node.where)];
};
