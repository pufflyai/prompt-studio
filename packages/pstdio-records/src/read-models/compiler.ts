import { jsonSchema } from "pstdio-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import { ownerOf } from "../store/registry";
import {
  invalidModel as invalid,
  knownModelField as knownField,
  modelName as name,
  validateModelPlan,
} from "./admission";
import { ReadModelError } from "./errors";
import { validateModelBundleShape } from "./shape";
import type { CompiledBundle, CompiledModel, ModelBundle, ModelDefinition } from "./types";
import { modelFieldValue, modelHash, validateModelField } from "./values";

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
  if ("relations" in definition || "hierarchy" in definition)
    throw new ReadModelError("model_shape_unsupported", "This model requires an indexed relation profile");
  if (!definition.fields || typeof definition.fields !== "object" || Array.isArray(definition.fields))
    invalid("A model needs typed fields");
  const fields = Object.keys(definition.fields);
  const names = new Set(fields);
  const dependencies = new Map<string, Set<string>>();
  for (const field of fields) {
    name(field);
    const descriptor = definition.fields[field];
    if (descriptor && "lookup" in descriptor)
      throw new ReadModelError("model_shape_unsupported", "This field requires an indexed relation profile");
    dependencies.set(field, validateModelField(descriptor, names, inputs));
  }
  const checked = new Set<string>();
  const checkDependencies = (field: string, visiting: ReadonlySet<string>) => {
    if (checked.has(field)) return;
    if (visiting.has(field)) invalid("Model recipe has a dependency cycle");
    const next = new Set([...visiting, field]);
    for (const dependency of dependencies.get(field) ?? []) checkDependencies(dependency, next);
    checked.add(field);
  };
  for (const field of fields) checkDependencies(field, new Set());
  const extract = (value: JsonObject) => {
    const result: JsonObject = Object.create(null);
    const complete = new Set<string>();
    const visiting = new Set<string>();
    const resolve = (field: string): Json | undefined => {
      knownField(definition.fields, field);
      if (complete.has(field)) return result[field];
      if (visiting.has(field)) invalid("Model recipe has a dependency cycle");
      visiting.add(field);
      const current = modelFieldValue(value, definition.fields[field], resolve, parameters);
      visiting.delete(field);
      complete.add(field);
      if (current !== undefined) result[field] = current;
      return current;
    };
    fields.forEach(resolve);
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
  };
};

export const compileModelBundle = (
  owner: string,
  input: ModelBundle,
  parameters: JsonObject = {},
  options: { validateOnly?: boolean } = {},
): CompiledBundle => {
  ownerOf(`${owner}/model`);
  const definition = structuredClone(jsonSchema.parse(input)) as unknown as ModelBundle;
  validateModelBundleShape(definition);
  const captured = structuredClone(jsonSchema.parse(parameters)) as JsonObject;
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) invalid("Invalid model bundle");
  if (!captured || typeof captured !== "object" || Array.isArray(captured))
    invalid("Model parameters must be an object");
  name(definition.id);
  if (!Number.isSafeInteger(definition.version) || definition.version < 1) invalid("Invalid model bundle version");
  if (!definition.models || !definition.plans) invalid("Model bundle needs models and named plans");
  const fingerprint = modelHash(["row-local-model-v2", definition as unknown as Json, captured]);
  const id = modelHash([owner, definition.id, fingerprint]);
  const models = Object.fromEntries(
    Object.entries(definition.models).map(([key, model]) => [
      key,
      compileModel(owner, id, key, model, captured, definition.inputs ?? {}, options.validateOnly),
    ]),
  );
  for (const [planName, plan] of Object.entries(definition.plans)) validateModelPlan(planName, plan, models);
  return { id, owner, fingerprint, definition, models, parameters: captured };
};
