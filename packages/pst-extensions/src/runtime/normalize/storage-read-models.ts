import type { RecordKindDeclarations, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { jsonSchema } from "pstdio-sync-contracts";

const object = (input: unknown, label: string) => {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error(`Read-model ${label} must be an object`);
  return input as Record<string, unknown>;
};
const validateSources = (input: unknown, kinds: RecordKindDeclarations) => {
  for (const raw of Object.values(object(input, "models"))) {
    const model = object(raw, "model");
    if (!Array.isArray(model.kinds) || !model.kinds.length)
      throw new Error("A read model requires declared source kinds");
    for (const kind of model.kinds)
      if (typeof kind !== "string" || !Object.hasOwn(kinds, kind))
        throw new Error("A read model names an undeclared source kind");
  }
};

/** Preserve the complete recipe. The actual Core compiler gates semantic readiness before admission. */
export const normalizeStorageReadModels = (input: unknown, kinds: RecordKindDeclarations) => {
  if (input === undefined) return undefined;
  const copied = structuredClone(jsonSchema.parse(input));
  if (!Array.isArray(copied)) throw new Error("Storage readModels must be an array");
  const ids = new Set<string>();
  for (const raw of copied) {
    const bundle = object(raw, "bundle");
    if (typeof bundle.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(bundle.id))
      throw new Error("Invalid read-model bundle name");
    if (ids.has(bundle.id)) throw new Error("Duplicate read-model bundle");
    ids.add(bundle.id);
    if (typeof bundle.version !== "number" || !Number.isSafeInteger(bundle.version) || bundle.version < 1)
      throw new Error("Invalid read-model bundle version");
    validateSources(bundle.models, kinds);
    object(bundle.plans, "plans");
  }
  return copied as unknown as RecordReadModelBundle[];
};
