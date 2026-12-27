import { jsonSchema } from "pst-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import { ownerOf } from "../store/registry";
import {
  invalidModel as invalid,
  knownModelField as knownField,
  modelName as name,
  validateModelPlan,
} from "./admission";
import { ReadModelError } from "./errors";
import { modelFieldGraph } from "./field-graph";
import { compileModelRelations } from "./relation-compiler";
import { validateModelSelections } from "./relation-selection";
import type { ModelRelatedTest, ModelRowIdentity } from "./relation-types";
import { validateModelBundleShape } from "./shape";
import type { CompiledBundle, CompiledModel, ModelBundle, ModelDefinition, ReadModelLookup } from "./types";
import { modelFieldValue, modelHash } from "./values";

const compileModel = (
  owner: string,
  bundle: string,
  modelName: string,
  definition: ModelDefinition,
  parameters: JsonObject,
  inputs: NonNullable<ModelBundle["inputs"]>,
  validateOnly = false,
): CompiledModel => {
  name(modelName);
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) invalid("Invalid model declaration");
  if (!Array.isArray(definition.kinds) || !definition.kinds.length) invalid("A model needs source kinds");
  for (const kind of definition.kinds) if (ownerOf(kind) !== owner) invalid("Model source belongs to another owner");
  if ("hierarchy" in definition)
    throw new ReadModelError("model_shape_unsupported", "This model requires an indexed relation profile");
  if (!definition.fields || typeof definition.fields !== "object" || Array.isArray(definition.fields))
    invalid("A model needs typed fields");
  const { fields, dependencies, deferred } = modelFieldGraph(definition, inputs);
  const extract = (
    value: JsonObject,
    selected: readonly string[] = fields.filter((field) => !deferred.has(field)),
    identity?: ModelRowIdentity,
    related?: ModelRelatedTest,
    lookup?: ReadModelLookup,
  ) => {
    const result: JsonObject = Object.create(null);
    const complete = new Set<string>();
    const visiting = new Set<string>();
    const resolve = (field: string): Json | undefined => {
      knownField(definition.fields, field);
      if (complete.has(field)) return result[field];
      if (visiting.has(field)) invalid("Model recipe has a dependency cycle");
      visiting.add(field);
      const descriptor = definition.fields[field];
      const current = descriptor.lookup
        ? lookup?.(descriptor.lookup)
        : modelFieldValue(value, descriptor, resolve, parameters, identity, related);
      visiting.delete(field);
      complete.add(field);
      if (current !== undefined) result[field] = current;
      return current;
    };
    selected.forEach(resolve);
    return result;
  };
  // Resolve the static dependency graph even when a new source kind has no records yet.
  if (!validateOnly) extract({});
  return {
    id: modelHash([owner, bundle, modelName, definition as unknown as Json, parameters]),
    name: modelName,
    definition,
    fields,
    extract,
    parameters,
    dependencies,
    deferred,
  };
};

export const compileModelBundle = (
  owner: string,
  input: unknown,
  parameters: JsonObject = {},
  options: { validateOnly?: boolean } = {},
): CompiledBundle => {
  ownerOf(`${owner}/model`);
  const definition = structuredClone(jsonSchema.parse(input)) as unknown as ModelBundle;
  const template = options.validateOnly ? structuredClone(definition) : undefined;
  const captured = structuredClone(jsonSchema.parse(parameters)) as JsonObject;
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) invalid("Invalid model bundle");
  if (!captured || typeof captured !== "object" || Array.isArray(captured))
    invalid("Model parameters must be an object");
  validateModelBundleShape(definition, (key) => {
    const inputs = definition.inputs ?? {};
    if (!Object.hasOwn(inputs, key)) return invalid("Undeclared expression input");
    if (options.validateOnly) return null;
    const input = inputs[key]!;
    if (!Object.hasOwn(captured, key)) {
      if (input.optional) return null;
      return invalid("Missing expression input");
    }
    const value = captured[key];
    if (value === null || (Array.isArray(value) ? "array" : typeof value) !== input.type)
      return invalid("Invalid expression input");
    return value;
  });
  name(definition.id);
  if (!Number.isSafeInteger(definition.version) || definition.version < 1) invalid("Invalid model bundle version");
  if (!definition.models || !definition.plans) invalid("Model bundle needs models and named plans");
  // Rebuild maintained conditions that may have cached UTF-16 comparisons.
  // Bundles without conditions can keep their existing materialized rows.
  const hasConditions = Object.values(definition.models).some((model) =>
    Object.values(model.fields).some((field) => field.derive?.kind === "condition"),
  );
  const layout = hasConditions ? "row-local-model-v3" : "row-local-model-v2";
  const fingerprint = modelHash([layout, definition as unknown as Json, captured]);
  const id = modelHash([owner, definition.id, fingerprint]);
  const models = Object.fromEntries(
    Object.entries(definition.models).map(([key, model]) => [
      key,
      compileModel(owner, id, key, model, captured, definition.inputs ?? {}, options.validateOnly),
    ]),
  );
  for (const model of Object.values(models)) model.context = id;
  compileModelRelations(models);
  validateModelSelections(definition);
  for (const [planName, plan] of Object.entries(definition.plans))
    validateModelPlan(planName, plan, models, definition.inputs);
  return { id, owner, fingerprint, definition: template ?? definition, models, parameters: captured };
};
