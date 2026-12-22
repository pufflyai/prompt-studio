import { ReadModelError } from "./errors";

const invalid = (message: string): never => {
  throw new ReadModelError("model_input_invalid", message);
};
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Invalid model recipe object");
  return value as Record<string, unknown>;
};
const keys = (value: unknown, allowed: readonly string[]) => {
  const result = object(value);
  for (const key of Object.keys(result)) if (!allowed.includes(key)) invalid(`Unknown model recipe member: ${key}`);
  return result;
};
const list = (value: unknown, visit: (entry: unknown) => void) => {
  if (!Array.isArray(value)) invalid("Invalid model recipe list");
  for (const entry of value as unknown[]) visit(entry);
};
const entries = (value: unknown, visit: (entry: unknown) => void, required = false) => {
  const result = object(value);
  if (required && !Object.keys(result).length) invalid("A bundle needs source models and named plans");
  for (const entry of Object.values(result)) visit(entry);
};

/** Close the expression union before invoking the shared evaluator, whose legacy shapes are permissive. */
type CaptureInput = (name: string) => unknown;
const expression = (value: unknown, depth = 0, capture?: CaptureInput) => {
  if (depth > 24) invalid("Model expression is too deep");
  const node = object(value);
  const visit = (child: unknown) => expression(child, depth + 1, capture);
  if (Object.hasOwn(node, "literal")) keys(node, ["literal"]);
  else if (capture && Object.hasOwn(node, "parameter")) {
    keys(node, ["parameter"]);
    if (typeof node.parameter !== "string") return invalid("Invalid expression input name");
    // This is the compiler's private copy. Captured JSON is data, never another expression.
    node.literal = capture(node.parameter);
    delete node.parameter;
  } else if (Object.hasOwn(node, "field")) keys(node, ["field", "up"]);
  else if (Object.hasOwn(node, "variable")) keys(node, ["variable"]);
  else if (Object.hasOwn(node, "get")) {
    keys(node, ["get", "key"]);
    visit(node.get);
    if (typeof node.key === "object") visit(node.key);
  } else if (Object.hasOwn(node, "each")) {
    keys(node, ["each", "as", "mode", "where"]);
    visit(node.each);
    visit(node.where);
  } else {
    keys(node, ["op", "args"]);
    list(node.args, visit);
  }
};

const scalarPredicate = (node: Record<string, unknown>) => {
  keys(node, ["field", "op", "value"]);
  if (["missing", "empty", "notEmpty"].includes(String(node.op))) {
    if (Object.hasOwn(node, "value")) invalid("Unary model predicates have no value");
  } else if (!Object.hasOwn(node, "value")) invalid("Model predicate needs a value");
  if (node.value && typeof node.value === "object" && !Array.isArray(node.value)) {
    const input = object(node.value);
    if (Object.hasOwn(input, "parameter")) keys(input, ["parameter"]);
  }
};

const predicate = (value: unknown, depth = 0) => {
  if (depth > 8) invalid("Model predicate is too deep");
  const node = object(value);
  const visit = (child: unknown) => predicate(child, depth + 1);
  if (Object.hasOwn(node, "all")) {
    keys(node, ["all"]);
    list(node.all, visit);
  } else if (Object.hasOwn(node, "any")) {
    keys(node, ["any"]);
    list(node.any, visit);
  } else if (Object.hasOwn(node, "not")) {
    keys(node, ["not"]);
    visit(node.not);
  } else if (Object.hasOwn(node, "test")) {
    keys(node, ["test"]);
    expression(node.test);
  } else if (Object.hasOwn(node, "relation")) {
    keys(node, ["relation", "where", "selectionParameter"]);
    if (node.where !== undefined) visit(node.where);
  } else {
    scalarPredicate(node);
  }
};

const validateLookup = (node: Record<string, unknown>) => {
  if (node.lookup !== undefined) {
    const lookup = keys(node.lookup, ["relation", "field"]);
    if (
      typeof lookup.relation !== "string" ||
      typeof lookup.field !== "string" ||
      node.path !== undefined ||
      node.derive !== undefined
    )
      invalid("Invalid lookup field");
  }
};
const field = (value: unknown, capture: CaptureInput) => {
  const node = keys(value, ["type", "role", "path", "derive", "lookup"]);
  if (node.role !== undefined && node.role !== "key" && node.role !== "projection") invalid("Invalid model field role");
  if (node.path !== undefined && !Array.isArray(node.path)) invalid("Invalid model source path");
  validateLookup(node);
  if (node.derive === undefined) return;
  const recipe = object(node.derive);
  if (recipe.kind === "string" || recipe.kind === "timestamp") keys(recipe, ["kind"]);
  else if (recipe.kind === "stringList") keys(recipe, ["kind", "trim", "exclude"]);
  else if (recipe.kind === "selections") keys(recipe, ["kind", "selectionPath", "mode"]);
  else if (recipe.kind === "expression") {
    keys(recipe, ["kind", "expression"]);
    expression(recipe.expression, 0, capture);
  } else if (recipe.kind === "enum") keys(recipe, ["kind", "field", "optionsParameter", "mode"]);
  else if (recipe.kind === "markdownTitle") keys(recipe, ["kind", "fallbackPath", "empty"]);
  else if (recipe.kind === "date") keys(recipe, ["kind", "field", "viewerParameter", "part"]);
  else if (recipe.kind === "itemKey") keys(recipe, ["kind", "prefix", "codec"]);
  else if (recipe.kind === "condition") {
    keys(recipe, ["kind", "cases", "otherwise"]);
    if (!Object.hasOwn(recipe, "otherwise")) invalid("A condition needs its otherwise literal");
    list(recipe.cases, (entry) => {
      const branch = keys(entry, ["when", "value"]);
      if (!Object.hasOwn(branch, "value")) invalid("A condition needs a literal result");
      predicate(branch.when);
    });
  } else throw new ReadModelError("model_shape_unsupported", "This recipe needs its indexed profile");
};

const summary = (value: unknown) => {
  const node = keys(value, ["groupBy", "metrics", "fingerprint"]);
  if (node.metrics !== undefined) entries(node.metrics, (metric) => keys(metric, ["operation", "field", "when"]));
};
const plan = (value: unknown) => {
  const node = keys(value, ["model", "parameters", "fields", "where", "orderBy", "summaries", "view"]);
  if (node.parameters !== undefined)
    entries(node.parameters, (entry) => {
      const parameter = keys(entry, ["type", "optional", "nullable", "model", "plans"]);
      if (
        parameter.nullable !== undefined &&
        (typeof parameter.nullable !== "boolean" || !["string", "number", "boolean"].includes(String(parameter.type)))
      )
        invalid("Nullable parameters require an explicitly declared scalar type");
      if (parameter.optional !== undefined && typeof parameter.optional !== "boolean")
        invalid("Invalid optional plan parameter");
    });
  if (node.orderBy !== undefined) list(node.orderBy, (entry) => keys(entry, ["field", "direction", "localeParameter"]));
  if (node.where !== undefined) predicate(node.where);
  if (node.summaries !== undefined) entries(node.summaries, summary);
};
const modelSource = (source: Record<string, unknown>) => {
  keys(source, ["bundle", "model", "plan", "field", "limit"]);
  if (typeof source.model !== "string" || !source.model || typeof source.field !== "string" || !source.field)
    invalid("Invalid model input source");
  for (const key of ["bundle", "plan"])
    if (source[key] !== undefined && (typeof source[key] !== "string" || !source[key]))
      invalid("Invalid named model input source");
  if (!Number.isSafeInteger(source.limit) || Number(source.limit) < 1 || Number(source.limit) > 500)
    invalid("Invalid model input source bound");
};
const input = (value: unknown) => {
  const node = keys(value, ["type", "source", "optional"]);
  if (!["string", "number", "boolean", "array", "object"].includes(String(node.type)))
    invalid("Invalid model input type");
  if (node.optional !== undefined && typeof node.optional !== "boolean") invalid("Invalid optional model input");
  if (node.source === "parameter") return;
  const source = object(node.source);
  if (Object.hasOwn(source, "setting")) {
    keys(source, ["setting"]);
    if (typeof source.setting !== "string" || !source.setting) invalid("Invalid setting source");
  } else {
    modelSource(source);
  }
};

/** Unknown recipe data must never acquire the readiness of the subset we happen to understand. */
export const validateModelBundleShape = (value: unknown, capture: CaptureInput) => {
  const bundle = keys(value, ["id", "version", "inputs", "models", "plans"]);
  if (bundle.inputs !== undefined) entries(bundle.inputs, input);
  entries(
    bundle.models,
    (value) => {
      const model = keys(value, ["kinds", "fields", "relations", "hierarchy"]);
      entries(model.fields, (entry) => field(entry, capture));
      if (model.relations !== undefined)
        entries(model.relations, (edge) => {
          const relation = keys(edge, ["model", "on"]);
          list(relation.on, (on) => keys(on, ["sourceField", "targetField", "op"]));
        });
    },
    true,
  );
  entries(bundle.plans, plan, true);
};
