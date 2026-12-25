import { resolveSelectedValues } from "pst-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import type { ModelField } from "./types";

/** Dependency normalization deliberately differs from generic alias-array membership. */
export const modelStringList = (
  current: Json | undefined,
  recipe: Extract<NonNullable<ModelField["derive"]>, { kind: "stringList" }>,
) => {
  const values = typeof current === "string" ? [current] : current;
  if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) return [];
  return values
    .map((value) => (recipe.trim ? String(value).trim() : String(value)))
    .filter((value) => value.length && !recipe.exclude?.includes(value));
};

export const modelSelections = (current: Json | undefined, changes: Json | undefined, mode?: "members") => {
  const object = (value: Json | undefined): JsonObject =>
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const legacy = object(current);
  const selected = object(changes);
  const resolved = Object.fromEntries(
    [...new Set([...Object.keys(legacy), ...Object.keys(selected)])].map((key) => [
      key,
      resolveSelectedValues(legacy[key], selected[key]),
    ]),
  );
  if (mode !== "members") return resolved;
  return Object.entries(resolved).flatMap(([key, options]) => [
    JSON.stringify([key]),
    ...options.map((option) => JSON.stringify([key, option])),
  ]);
};

export const validateArrayRecipe = (field: ModelField) => {
  const recipe = field.derive;
  if (recipe?.kind === "stringList") {
    if (
      field.type !== "array" ||
      (recipe.trim !== undefined && typeof recipe.trim !== "boolean") ||
      (recipe.exclude !== undefined &&
        (!Array.isArray(recipe.exclude) || recipe.exclude.some((value) => typeof value !== "string")))
    )
      throw new ReadModelError("model_input_invalid", "Invalid dependency string-list recipe");
  }
  if (
    recipe?.kind === "selections" &&
    ((recipe.mode !== undefined && recipe.mode !== "members") ||
      field.type !== (recipe.mode === "members" ? "array" : "object") ||
      !Array.isArray(recipe.selectionPath) ||
      recipe.selectionPath.some((part) => typeof part !== "string" || !part))
  )
    throw new ReadModelError("model_input_invalid", "Invalid selection projection recipe");
};
