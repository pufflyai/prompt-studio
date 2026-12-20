import { projectCollectionPrefix } from "pst-api-contracts/extension-host";
import type { RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import type { ModelBundle, ReadModelEngine } from "pstdio-records";
import { memoryModelError, validateMemoryModelSources } from "./memory-read-model-inputs";

/** Qualify without dropping any public member; Core returns the closed, validated declaration. */
export const initializeMemoryModelCatalog = (input: {
  projectId: string;
  engine: ReadModelEngine;
  definitions: readonly RecordReadModelBundle[];
  publicBundles: Map<string, RecordReadModelBundle>;
  bundles: Map<string, ModelBundle>;
  kindName(kind: string): string;
  qualified(id: string): string;
}) => {
  const definitions = new Map<string, RecordReadModelBundle>();
  const bundles = new Map<string, ModelBundle>();
  for (const definition of input.definitions) {
    if (definitions.has(definition.id)) throw memoryModelError("model_input_invalid", "Duplicate model bundle");
    const qualified = structuredClone(definition);
    for (const model of Object.values(qualified.models)) {
      model.kinds = model.kinds.map(input.kindName);
      for (const field of Object.values(model.fields))
        if (field.derive?.kind === "itemKey")
          field.derive.prefix = input.qualified(
            field.derive.codec === "project-collection-v1"
              ? projectCollectionPrefix(input.projectId, field.derive.prefix)
              : field.derive.prefix,
          );
    }
    const parsed = input.engine.validateDefinition(qualified);
    definitions.set(definition.id, definition);
    bundles.set(definition.id, parsed);
  }
  validateMemoryModelSources(bundles);
  input.engine.setBundles([...bundles.values()]);
  for (const [id, definition] of definitions) input.publicBundles.set(id, definition);
  for (const [id, definition] of bundles) input.bundles.set(id, definition);
};
