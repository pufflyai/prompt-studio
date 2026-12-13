import { deriveMarkdownTitle, formatViewDate, validateViewDateFormat } from "pstdio-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import type { ModelField, ModelInputDefinition } from "./types";

const invalid = (message: string): never => {
  throw new ReadModelError("model_input_invalid", message);
};

export const profileViewer = (parameters: JsonObject, parameter: string, part: "day" | "text" | "timestamp") => {
  const viewer = parameters[parameter];
  if (
    !viewer ||
    typeof viewer !== "object" ||
    Array.isArray(viewer) ||
    Object.keys(viewer).some((key) => key !== "locale" && key !== "timeZone") ||
    typeof viewer.locale !== "string" ||
    typeof viewer.timeZone !== "string"
  )
    return invalid("A date viewer needs its exact captured locale and time zone");
  const format = { locale: viewer.locale, timeZone: viewer.timeZone, part };
  validateViewDateFormat(format);
  return format;
};

export const validateProfileRecipe = (
  field: ModelField,
  names: ReadonlySet<string>,
  inputs: Readonly<Record<string, ModelInputDefinition>>,
) => {
  const recipe = field.derive;
  if (recipe?.kind === "markdownTitle") {
    if (
      field.type !== "string" ||
      field.role === "key" ||
      !Array.isArray(recipe.fallbackPath) ||
      recipe.fallbackPath.some((part) => typeof part !== "string" || !part) ||
      typeof recipe.empty !== "string"
    )
      invalid("A Markdown title needs a file-valued string and a typed fallback path");
  }
  if (recipe?.kind === "date") {
    if (
      !names.has(recipe.field) ||
      inputs[recipe.viewerParameter]?.type !== "object" ||
      !["day", "text", "timestamp"].includes(recipe.part) ||
      field.type !== (recipe.part === "text" ? "string" : "number") ||
      (recipe.part === "text" && field.role === "key")
    )
      invalid("A date recipe needs a declared source, viewer and matching value type");
    return new Set([recipe.field]);
  }
  return new Set<string>();
};

export const profileRecipeValue = (
  value: JsonObject,
  current: Json | undefined,
  recipe: NonNullable<ModelField["derive"]>,
  resolve: (name: string) => Json | undefined,
  parameters: JsonObject,
  path: (value: Json, path: readonly string[]) => Json | undefined,
) => {
  if (recipe.kind === "markdownTitle")
    return typeof current === "string" && current.length
      ? deriveMarkdownTitle(current, recipe.empty)
      : path(value, recipe.fallbackPath);
  if (recipe.kind === "date")
    return formatViewDate(resolve(recipe.field), profileViewer(parameters, recipe.viewerParameter, recipe.part));
  return current;
};
