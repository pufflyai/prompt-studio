import { invalidModel as invalid, modelName as name } from "./admission";

import { isModelFileField } from "./file-fields";
import type { ModelBundle, ModelDefinition } from "./types";
import { validateModelField } from "./values";

/** Fixed recipe dependencies; no source body or viewer computation occurs during static validation. */
export const modelFieldGraph = (definition: ModelDefinition, inputs: NonNullable<ModelBundle["inputs"]>) => {
  const fields = Object.keys(definition.fields);
  const names = new Set(fields);
  const dependencies = new Map<string, Set<string>>();
  for (const field of fields) {
    name(field);
    const descriptor = definition.fields[field];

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
  const deferred = new Set<string>();
  const isLocal = (field: string): boolean => {
    const descriptor = definition.fields[field]!;
    return (
      !descriptor.lookup &&
      descriptor.derive?.kind !== "condition" &&
      [...(dependencies.get(field) ?? [])].every(isLocal)
    );
  };
  const isDeferred = (field: string): boolean =>
    definition.fields[field].role === "projection" ||
    definition.fields[field].lookup !== undefined ||
    definition.fields[field].derive?.kind === "date" ||
    definition.fields[field].derive?.kind === "condition" ||
    [...(dependencies.get(field) ?? [])].some(isDeferred);
  const carriesText = (field: string): boolean => {
    const recipe = definition.fields[field].derive;
    return (
      recipe?.kind === "markdownTitle" ||
      (recipe?.kind === "date" && recipe.part === "text") ||
      [...(dependencies.get(field) ?? [])].some(carriesText)
    );
  };
  for (const field of fields) {
    if (
      definition.fields[field].role === "projection" &&
      (!isModelFileField(definition.fields[field]) || !isLocal(field))
    )
      invalid("Projection fields require row-local file values");
    if (isDeferred(field)) deferred.add(field);
    if (definition.fields[field].role === "key" && definition.fields[field].type === "string" && carriesText(field))
      invalid("Title and date text dependencies must remain private file values");
    const recipe = definition.fields[field].derive;
    if (recipe?.kind === "date") {
      const source = definition.fields[recipe.field];
      if (!["string", "number"].includes(source.type) || source.derive?.kind === "date")
        invalid("A date needs a local string or number source");
    }
  }
  return { fields, dependencies, deferred };
};
