import type { AssetStore, StorageObserver, StorageOwner } from "pst-sync";
import { createLegacyRecordStorage, moveCollection, scopeRecordStorage, storageRecordId } from "pst-sync/records";
import type { StorageTextDeclaration } from "pst-sync-contracts";
import type { DbClient } from "../../db/connection.pglite";
import { createArtifactFileProjectionsDBService } from "./artifact-file-projections";
import { dataMigrationContext } from "./data-migration-context";
import { createStorageMigrations } from "./data-migrations";
import { createDocumentStorageDBService } from "./document-storage";
import { legacyService } from "./legacy-service";
import type { CollectionScope, KvScope } from "./legacy-types";
import { createNativeDocumentRoomsDBService } from "./native-document-rooms";
import { createNativeFileProjectionsDBService } from "./native-file-projections";
import { resolveNativeRecordAddress } from "./native-source-address";
import { createPersonalHistoryIndex } from "./personal-history-index";
import { installRecordIndexes } from "./record-index-installation";
import { storedProjectExtensions } from "./recovery-content";
import { createRecoveryPoints } from "./recovery-points";
import { getExtensionStorageOwner } from "./storage-owner";

export type { CollectionScope, KvScope, SetCollectionItemInput, SetKvInput } from "./legacy-types";

export const createExtensionStorageDBService = (
  db: DbClient,
  observer?: StorageObserver,
  options: {
    freeBytes?: () => Promise<number>;
    legacyRecoveryOwners?: readonly string[];
    withProjectWork?: <T>(id: string, task: () => Promise<T>) => Promise<T>;
  } = {},
) => {
  const documents = createDocumentStorageDBService(db, observer, undefined, options.withProjectWork);
  const scopeFor = async (scope: KvScope) => {
    const owner = await getExtensionStorageOwner(db, scope.extension_instance_id);
    if (!owner) return null;
    return createLegacyRecordStorage({ records: documents.open({ owner }).records }).scope(
      scope.scope_type,
      scope.scope_id,
    );
  };
  return {
    resolveNativeRecordAddress: (
      owner: StorageOwner,
      input: { recordId: string; documentKey: string; field?: string },
    ) => resolveNativeRecordAddress(db, owner, input),
    installIndexes: (owners: Parameters<typeof installRecordIndexes>[1], validate: () => void = () => {}) =>
      installRecordIndexes(db, owners, validate),
    storedProjectExtensions: (projectId: string) => storedProjectExtensions(db, projectId),
    recovery: createRecoveryPoints(db, documents, options),
    watch: documents.watch,
    flushStatistics: documents.flushStatistics,
    documents: documents.documents,
    /** Sign-out, return review and replaced-change notices for Cloud projects on this device. */
    cloudReturn: documents.cloudReturn,
    logs: documents.logs,
    personalHistoryIndex: createPersonalHistoryIndex(db),
    openTextDocument: documents.openTextDocument,
    openNativeTextDocument: documents.openNativeTextDocument,
    nativeRooms: createNativeDocumentRoomsDBService(db),
    nativeFileProjections: createNativeFileProjectionsDBService(db),
    fileProjections: createArtifactFileProjectionsDBService(db),
    migrate: createStorageMigrations(db, documents),
    /** Only valid while `migrate` runs for the same scope. */
    moveCollection: async (scope: CollectionScope, keyPrefix: string, signal?: AbortSignal) => {
      if (!dataMigrationContext.getStore()) throw new Error("A collection can only move inside storage.migrate");
      const owner = await getExtensionStorageOwner(db, scope.extension_instance_id);
      if (!owner) throw new Error("Storage owner not found");
      return moveCollection(documents.open({ owner }).records, {
        scopeType: scope.scope_type,
        scopeId: scope.scope_id,
        name: scope.collection,
        keyPrefix,
        signal,
      });
    },
    recordId: (scopeType: string, scopeId: string, key: string) => storageRecordId([scopeType, scopeId, "kv"], key),
    open: async (input: { owner: StorageOwner; assets?: AssetStore; textFields?: StorageTextDeclaration[] }) => {
      const storage = documents.open(input);
      return {
        ...storage,
        scopedRecords: (type: string, id: string) => scopeRecordStorage(storage.records, [type, id, "kv"]),
      };
    },
    ...legacyService(scopeFor),
  };
};
