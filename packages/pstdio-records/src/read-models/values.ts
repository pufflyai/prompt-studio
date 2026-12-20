import { createHash } from "node:crypto";
import {
  canonicalJson,
  evaluateStorageExpression,
  validateStorageExpression,
  validateStorageExpressionResult,
} from "pst-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import { modelSelections, modelStringList, validateArrayRecipe } from "./array-recipes";
import { ReadModelError } from "./errors";
import { profileRecipeValue, validateProfileRecipe } from "./profile-recipes";
import { conditionDependencies, modelCondition } from "./relation-condition";
import { modelItemKey, validateItemKey } from "./relation-keys";
import type { ModelRelatedTest, ModelRowIdentity } from "./relation-types";
import type { ModelField, ModelInputDefinition } from "./types";

export const modelHash = (value: Json) => createHash("sha256").update(canonicalJson(value)).digest("hex");

export const modelPath = (value: Json, path: readonly string[]) => {
  let current: Json | undefined = value;
  for (const part of path) {
    if (current === null || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = Object.hasOwn(current, part) ? current[part] : undefined;
  }
  return current;
};

export const typedModelValue = (value: Json | undefined, type: ModelField["type"]) => {
  if (value === undefined || value === null) return value;
  if (type === "array") return Array.isArray(value) ? value : undefined;
  if (type === "object") return typeof value === "object" && !Array.isArray(value) ? value : undefined;
  if (typeof value === "number" && !Number.isFinite(value)) return undefined;
  return typeof value === type ? value : undefined;
};

const enumValue = (
  recipe: Extract<NonNullable<ModelField["derive"]>, { kind: "enum" }>,
  resolve: (name: string) => Json | undefined,
  parameters: JsonObject,
) => {
  const input = parameters[recipe.optionsParameter];
  if (!Array.isArray(input)) throw new ReadModelError("model_input_invalid", "Enum options must be an array");
  const values = input.map((option) => {
    if (typeof option === "string") return option;
    if (option && typeof option === "object" && !Array.isArray(option) && typeof option.value === "string")
      return option.value;
    throw new ReadModelError("model_input_invalid", "Invalid enum option identity");
  });
  const options = new Map(values.map((option, index) => [option, index]));
  const selected = resolve(recipe.field);
  if (recipe.mode === "group") return typeof selected === "string" && options.has(selected) ? selected : null;
  if (typeof selected !== "string" || !selected) return null;
  return options.get(selected) ?? options.size + 1;
};

const conditionValue = (
  recipe: Extract<NonNullable<ModelField["derive"]>, { kind: "condition" }>,
  resolve: (name: string) => Json | undefined,
  related?: ModelRelatedTest,
) => {
  const selected = recipe.cases.find((entry) => modelCondition(entry.when, resolve, related));
  return selected ? selected.value : recipe.otherwise;
};

export const modelFieldValue = (
  value: JsonObject,
  field: ModelField,
  resolve: (name: string) => Json | undefined,
  parameters: JsonObject,
  identity?: ModelRowIdentity,
  related?: ModelRelatedTest,
) => {
  let current = modelPath(value, field.path ?? []);
  const recipe = field.derive;
  if (recipe?.kind === "condition") current = conditionValue(recipe, resolve, related);
  else if (recipe?.kind === "itemKey") current = identity ? modelItemKey(identity.id, recipe) : undefined;
  else if (recipe?.kind === "string") current = String(current);
  else if (recipe?.kind === "timestamp") {
    const instant = typeof current === "string" ? Date.parse(current) : Number.NaN;
    current = Number.isFinite(instant) ? instant : undefined;
  } else if (recipe?.kind === "stringList") current = modelStringList(current, recipe);
  else if (recipe?.kind === "selections")
    current = modelSelections(current, modelPath(value, recipe.selectionPath), recipe.mode);
  else if (recipe?.kind === "expression") {
    current = evaluateStorageExpression(recipe.expression, resolve, { value: current });
  } else if (recipe?.kind === "enum") current = enumValue(recipe, resolve, parameters);
  else if (recipe) current = profileRecipeValue(value, current, recipe, resolve, parameters, modelPath);
  return typedModelValue(current, field.type);
};

const validateLocalField = (field: ModelField) => {
  if (!field || !["string", "number", "boolean", "array", "object"].includes(field.type))
    throw new ReadModelError("model_input_invalid", "Invalid projected field type");
  if (
    field.derive &&
    ![
      "string",
      "timestamp",
      "stringList",
      "selections",
      "expression",
      "enum",
      "markdownTitle",
      "date",
      "itemKey",
      "condition",
    ].includes(field.derive.kind)
  )
    throw new ReadModelError("model_shape_unsupported", "The declared projection recipe is not admitted");
  if (field.derive?.kind === "enum" && !["group", "rank"].includes(field.derive.mode))
    throw new ReadModelError("model_shape_unsupported", "This enum recipe requires its membership profile");
  if (field.derive?.kind === "string" && field.type !== "string")
    throw new ReadModelError("model_input_invalid", "String projection requires a string field");
  if (field.derive?.kind === "timestamp" && field.type !== "number")
    throw new ReadModelError("model_input_invalid", "Timestamp projection requires a number field");
  if (field.derive?.kind === "enum" && field.type !== (field.derive.mode === "rank" ? "number" : "string"))
    throw new ReadModelError("model_input_invalid", "Enum projection has the wrong result type");
  if (field.path?.some((part) => typeof part !== "string" || !part))
    throw new ReadModelError("model_input_invalid", "Invalid projected field path");
  if (!field.derive && !field.lookup && !Array.isArray(field.path))
    throw new ReadModelError("model_input_invalid", "A local projection needs a source path");
};

export const validateModelField = (
  field: ModelField,
  names: ReadonlySet<string>,
  inputs: Readonly<Record<string, ModelInputDefinition>>,
) => {
  validateLocalField(field);
  validateArrayRecipe(field);
  validateItemKey(field);
  const dependencies = new Set([
    ...validateProfileRecipe(field, names, inputs),
    ...conditionDependencies(field, names),
  ]);
  if (field.derive?.kind === "expression") {
    validateStorageExpression(
      field.derive.expression,
      (name, up) => {
        if (up || !names.has(name)) throw new ReadModelError("model_input_invalid", "Unknown local recipe field");
        dependencies.add(name);
      },
      new Set(["value"]),
    );
    validateStorageExpressionResult(field.derive.expression, field.type);
  }
  if (field.derive?.kind === "enum" && !names.has(field.derive.field))
    throw new ReadModelError("model_input_invalid", "Unknown enum source field");
  if (field.derive?.kind === "enum") {
    const parameter = field.derive.optionsParameter;
    if (typeof parameter !== "string" || !Object.hasOwn(inputs, parameter) || inputs[parameter].type !== "array")
      throw new ReadModelError("model_input_invalid", "Enum options must name a declared array input");
    dependencies.add(field.derive.field);
  }
  return dependencies;
};
