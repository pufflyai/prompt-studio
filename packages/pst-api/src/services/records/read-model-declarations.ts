import { projectCollectionPrefix } from "pst-api-contracts/extension-host";
import type { RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import { jsonSchema } from "pst-sync-contracts";
import type { ModelBundle, Schema } from "pstdio-records";
import { kindName, recordId } from "./identity";
import { recordModelError } from "./read-model-inputs";
import type { RecordModelDeclarationSnapshot } from "./read-model-types";

/** Values and their source revision are copied together before any preparation yields. */
export const ownRecordModelDeclarations = (captured: RecordModelDeclarationSnapshot) => {
  const data = structuredClone({
    bundles: captured.bundles,
    revision: captured.revision,
    ...(captured.settingsContext ? { settingsContext: captured.settingsContext } : {}),
  });
  jsonSchema.parse(data);
  if (
    !Array.isArray(data.bundles) ||
    !data.revision ||
    typeof data.revision !== "object" ||
    Array.isArray(data.revision)
  )
    throw recordModelError("model_source_changed", "Missing normalized runtime declaration revision");
  let closed: Promise<void> | undefined;
  return {
    ...data,
    close: () => {
      closed ??= Promise.resolve().then(() => captured.close());
      return closed;
    },
  };
};

export const qualifyRecordModelDeclaration = (
  { ownerId: owner, projectId }: { ownerId: string; projectId: string },
  schema: Schema,
  definition: RecordReadModelBundle,
) => {
  const data = structuredClone(definition);
  jsonSchema.parse(data);
  for (const model of Object.values(data.models)) {
    const kinds = model.kinds.map((kind) => kindName(owner, kind));
    for (const kind of kinds)
      if (!schema[kind]) throw recordModelError("model_input_invalid", `Undeclared source kind: ${kind}`);
    model.kinds = kinds;
    for (const field of Object.values(model.fields))
      if (field.derive?.kind === "itemKey")
        field.derive.prefix = recordId(
          owner,
          field.derive.codec === "project-collection-v1"
            ? projectCollectionPrefix(projectId, field.derive.prefix)
            : field.derive.prefix,
        );
  }
  // Preserve all members: Core explicitly refuses profiles it has not implemented.
  return data as unknown as ModelBundle;
};
