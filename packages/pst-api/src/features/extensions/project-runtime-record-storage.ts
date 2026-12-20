import { extensionSettingDefinitionRecordSchema } from "pst-api-contracts";
import type { RecordKindDeclarations, RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import { type ExtensionRuntime, toSettingDefinitionRecord } from "pst-extensions";
import { jsonSchema } from "pst-sync-contracts";
import { requestHash } from "../../services/records/identity";
import { artifactDocumentKind, artifactRecordKind } from "../../services/shared-files/artifact-storage";
import type { ExtensionSettingsContext } from "./extension-settings-service";
import { type EnabledExtensionSource, resolveEnabledSourceForRecord } from "./project-extension-runtime-snapshot";

export interface RuntimeRecordStorage {
  extensionId: string;
  extensionInstanceId: string;
  installedExtensionId: string;
  sourcePath: string;
  sourceRevision: string | null;
  kinds: RecordKindDeclarations;
  bundles: readonly RecordReadModelBundle[];
  settingsContext: ExtensionSettingsContext;
  fingerprint: string;
}

const freezeOwned = <T>(value: T) => {
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) freezeOwned(nested);
    Object.freeze(value);
  }
  return value;
};

/** Copy only normalized JSON metadata. The loader's definition identity still owns executable contributions. */
export const ownRuntimeRecordStorage = (
  projectId: string,
  runtime: ExtensionRuntime,
  enabled: EnabledExtensionSource[],
) => {
  const records = runtime.extensions.flatMap((extension) => {
    if (!extension.recordStorage) return [];
    const owner = resolveEnabledSourceForRecord(extension.sourcePath, enabled, runtime.extensions);
    if (!owner || owner.instance.scope_id !== projectId || owner.installedSource.extension_id !== extension.id)
      throw Object.assign(new Error("The record declaration's enabled source is unavailable"), {
        code: "model_source_changed",
      });
    const storage = structuredClone(extension.recordStorage);
    if (Object.hasOwn(storage.kinds, artifactRecordKind) || Object.hasOwn(storage.kinds, artifactDocumentKind))
      throw new Error("This record kind is reserved for artifact files");
    const mounted = runtime.artifactMounts.some((mount) => mount.extensionId === extension.id);
    const context = {
      extensionId: extension.id,
      extensionInstanceId: owner.instance.id,
      installedExtensionId: owner.installedSource.id,
    };
    const definitions: ExtensionSettingsContext["definitions"] = [];
    for (const setting of runtime.settings.filter((setting) => setting.extensionId === extension.id)) {
      const defined = Object.fromEntries(
        Object.entries(toSettingDefinitionRecord(setting)).filter(([, value]) => value !== undefined),
      );
      const parsed = extensionSettingDefinitionRecordSchema.safeParse(defined);
      if (!parsed.success) return [];
      definitions.push(parsed.data);
    }
    const data = {
      ...context,
      sourcePath: owner.installedSource.source_path,
      sourceRevision:
        owner.adoptedSource?.revisionId ?? owner.installedSource.loaded_revision ?? owner.installedSource.source_hash,
      kinds: mounted
        ? { ...storage.kinds, [artifactRecordKind]: {}, [artifactDocumentKind]: { text: ["/text"] } }
        : storage.kinds,
      bundles: storage.readModels ?? [],
      settingsContext: {
        ...context,
        definitions,
      },
    };
    // Existing Settings defaults stay authoritative even when they cannot be represented by a JSON model input.
    if (!jsonSchema.safeParse(data).success) return [];
    return [freezeOwned({ ...structuredClone(data), fingerprint: requestHash(data) } satisfies RuntimeRecordStorage)];
  });
  return Object.freeze(records);
};
