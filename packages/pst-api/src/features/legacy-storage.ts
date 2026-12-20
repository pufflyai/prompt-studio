import type { ExtensionApiMode } from "pst-api-contracts/extension-host";
import type { createExtensionResourceSequencesDBService, createExtensionStorageDBService } from "pst-db";

export type LegacyStorage = ReturnType<typeof createExtensionStorageDBService>;
export type LegacySequences = ReturnType<typeof createExtensionResourceSequencesDBService>;

// Only legacy adapters enter these paths. Resolve lazily so merely constructing
// a command environment never starts a second storage backend.
export const legacyStorage = (deps: {
  extensionStorageService?: LegacyStorage;
  extensionApiMode?: ExtensionApiMode;
}) => {
  if (deps.extensionApiMode?.storage === "records" || !deps.extensionStorageService)
    throw new Error("Legacy extension storage is unavailable in this host");
  return deps.extensionStorageService;
};
export const legacySequences = (deps: {
  extensionResourceSequencesService?: LegacySequences;
  extensionApiMode?: ExtensionApiMode;
}) => {
  if (deps.extensionApiMode?.storage === "records" || !deps.extensionResourceSequencesService)
    throw new Error("Legacy resource sequences are unavailable in this host");
  return deps.extensionResourceSequencesService;
};
