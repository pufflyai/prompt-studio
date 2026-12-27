import { ReadModelError } from "./errors";
import { isModelFileField } from "./file-fields";
import { onlyModelMemberUses, validateModelMemberConjunctions } from "./membership-layout";
import { validateModelPredicate } from "./predicate";
import { modelPredicateFields } from "./sql";
import type {
  CompiledModel,
  ModelField,
  ModelInputDefinition,
  ModelOrder,
  ModelPlan,
  ModelSummaryDefinition,
} from "./types";

export const invalidModel = (message: string): never => {
  throw new ReadModelError("model_input_invalid", message);
};
export const modelName = (value: string) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value))
    invalidModel("Invalid model declaration name");
};
export const knownModelField = (fields: Readonly<Record<string, ModelField>>, field: string) => {
  if (!Object.hasOwn(fields, field)) invalidModel(`Unknown projected field: ${field}`);
};

const validateMetrics = (
  fields: Readonly<Record<string, ModelField>>,
  definition: ModelSummaryDefinition["metrics"],
) => {
  const metrics = Object.values(definition ?? {});
  if (metrics.length > 16) invalidModel("A summary has at most sixteen metrics");
  for (const metric of metrics) {
    knownModelField(fields, metric.field);
    if (fields[metric.field].type !== "number" || !["sum", "min", "max"].includes(metric.operation))
      invalidModel("Invalid numeric summary recipe");
    const recipe = fields[metric.field].derive;
    if (
      metric.when &&
      (metric.operation !== "sum" ||
        recipe?.kind !== "expression" ||
        !("literal" in recipe.expression) ||
        recipe.expression.literal !== 1)
    )
      invalidModel("Conditional review sums require a declared literal-one field");
  }
};

const validateSummary = (fields: Readonly<Record<string, ModelField>>, summary: ModelSummaryDefinition) => {
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) invalidModel("Invalid model summary");
  if ((summary.groupBy?.length ?? 0) > 2 || (summary.groupBy !== undefined && !Array.isArray(summary.groupBy)))
    invalidModel("Planner summaries have at most two grouping fields");
  for (const field of summary.groupBy ?? []) {
    knownModelField(fields, field);
    if (isModelFileField(fields[field]))
      throw new ReadModelError("model_shape_unsupported", "This grouping needs its owned file profile");
  }
  validateMetrics(fields, summary.metrics);
  if (
    (summary.fingerprint?.length ?? 0) > 32 ||
    (summary.fingerprint !== undefined && !Array.isArray(summary.fingerprint))
  )
    invalidModel("A fingerprint has at most thirty-two fields");
  for (const field of summary.fingerprint ?? []) knownModelField(fields, field);
};

const validateOrder = (
  fields: Readonly<Record<string, ModelField>>,
  orderBy: readonly ModelOrder[],
  inputs: Readonly<Record<string, ModelInputDefinition>>,
) => {
  if (!Array.isArray(orderBy) || orderBy.length > 3) invalidModel("Plan needs an admitted Planner order");
  for (const order of orderBy) {
    knownModelField(fields, order.field);
    if (isModelFileField(fields[order.field]) && order.localeParameter === undefined)
      throw new ReadModelError("model_shape_unsupported", "This order needs its owned comparison profile");
    if (!["asc", "desc"].includes(order.direction)) invalidModel("Invalid model order direction");
    if (
      order.localeParameter !== undefined &&
      (fields[order.field].type !== "string" || inputs[order.localeParameter]?.type !== "string")
    )
      invalidModel("A locale order needs a declared string field and string input");
  }
};

const validatePlanSummaries = (model: CompiledModel, plan: ModelPlan) => {
  const fields = model.definition.fields;
  for (const summary of Object.values(plan.summaries ?? {})) {
    validateSummary(fields, summary);
    for (const metric of Object.values(summary.metrics ?? {}))
      if (metric.when) {
        validateModelPredicate(model, metric.when, {});
        // Summary filters read scalar columns. File-backed values and their presence use separate storage.
        if (modelPredicateFields(metric.when, model).some((field) => isModelFileField(fields[field])))
          throw new ReadModelError(
            "model_shape_unsupported",
            "Conditional review sums require declared scalar metadata",
          );
      }
  }
};

export const validateModelPlan = (
  planName: string,
  plan: ModelPlan,
  models: Readonly<Record<string, CompiledModel>>,
  inputs: Readonly<Record<string, ModelInputDefinition>> = {},
) => {
  modelName(planName);
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) invalidModel("Invalid named model plan");
  if (!Object.hasOwn(models, plan.model)) invalidModel("Plan needs a declared root model");
  const model = models[plan.model];
  const fields = model.definition.fields;
  if ("view" in plan) throw new ReadModelError("model_shape_unsupported", "This plan requires a renderer profile");
  if (!Array.isArray(plan.fields)) invalidModel("A plan needs declared projection fields");
  for (const field of plan.fields) knownModelField(fields, field);
  validateOrder(fields, plan.orderBy, inputs);
  for (const field of modelPredicateFields(plan.where, model)) {
    knownModelField(fields, field);
    if (isModelFileField(fields[field]) && !(fields[field].type === "array" && onlyModelMemberUses(plan.where, field)))
      throw new ReadModelError("model_shape_unsupported", "This predicate needs its owned file index profile");
  }
  for (const [parameter, descriptor] of Object.entries(plan.parameters ?? {})) {
    modelName(parameter);
    if (!["string", "number", "boolean", "strings", "selection"].includes(descriptor.type))
      invalidModel("Invalid plan parameter type");
  }
  validateModelPredicate(model, plan.where, plan.parameters ?? {});
  validateModelMemberConjunctions(plan.where);
  validatePlanSummaries(model, plan);
};
