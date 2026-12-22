import type { CompiledModel, ModelField } from "./types";

export const isModelFileField = (field: ModelField) =>
  field.type === "object" || field.type === "array" || (field.type === "string" && field.role !== "key");

export const modelFileFields = (model: CompiledModel) =>
  model.fields.filter((name) => !model.deferred?.has(name) && isModelFileField(model.definition.fields[name]));
