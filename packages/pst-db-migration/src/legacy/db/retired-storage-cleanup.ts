import { and, eq, like, type SQL, sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { DbClient } from "../../db/connection.pglite";
import { createExtensionIndexCleanup } from "../../db/retire-extension-indexes";
import { documents } from "../../db/schemas/documents";
import { invalidateMaintenance, legacyOwnerPrefix } from "../../db/startup-maintenance";
import { createAutomationDBService, RUN_RETENTION_MS } from "../services/automation/automation";
import { compactStorageTombstones } from "../services/extension-storage/compact-tombstones";
import {
  createDeferredDocumentSweep,
  pruneAllDocumentFiles,
} from "../services/extension-storage/document-file-retention";
import { legacyNodeRows } from "../services/extension-storage/index-node-upgrade";
import { pruneStorageOperations } from "../services/extension-storage/prune-operations";
import { purgeStorageTombstones } from "../services/extension-storage/purge-tombstones";
import { storageOwnerKey } from "../services/extension-storage/storage-owner-key";
import { deleteStorageDocuments } from "./delete-storage-documents";
import { createDependencyMarkerCleanup } from "./dependency-marker-upgrade";
import { createFolderCopyCatalogCleanup } from "./folder-copy-catalog-cleanup";

const BATCH_SIZE = 32;
const key = sql`(${documents.owner_id}, ${documents.key})`;
const address = (row: { ownerId: number; documentId: string }) => sql`(${row.ownerId}, ${row.documentId})`;

const removeRows = async (db: DbClient, filter: SQL, stopped: () => boolean, beforeDelete: () => Promise<void>) => {
  let after: SQL | undefined;
  while (!stopped()) {
    // The workbench shares this connection. Give queued work a turn between small deletes.
    await Bun.sleep(0);
    if (stopped()) return false;
    const batch = await db
      .select({
        ownerId: documents.owner_id,
        documentId: documents.key,
      })
      .from(documents)
      .where(and(filter, after ? sql`${key} > ${after}` : undefined))
      .orderBy(documents.owner_id, documents.key)
      .limit(BATCH_SIZE);
    if (!batch.length) return true;
    if (stopped()) return false;
    await beforeDelete();
    await deleteStorageDocuments(db, sql`${key} IN (${sql.join(batch.map(address), sql`, `)})`);
    after = address(batch.at(-1)!);
  }
  return false;
};

export const createRetiredStorageCleanup = (db: DbClient, path: string | null, owners: StorageOwner[]) => {
  let nextOwner = 0;
  let historyDone = false;
  let invalidated: Promise<void> | undefined;
  const beforeDelete = () =>
    (invalidated ??= invalidateMaintenance(path).catch((error) => {
      invalidated = undefined;
      throw error;
    }));
  return async (stopped: () => boolean) => {
    for (; nextOwner < owners.length; nextOwner++) {
      const owner = owners[nextOwner]!;
      const filter = and(eq(documents.owner_id, storageOwnerKey(owner)), like(documents.key, legacyNodeRows))!;
      if (!(await removeRows(db, filter, stopped, beforeDelete))) return;
    }
    if (!historyDone)
      historyDone = await removeRows(
        db,
        sql`${documents.owner_id} IN (SELECT id FROM owners WHERE starts_with(extension_id, ${legacyOwnerPrefix}))`,
        stopped,
        beforeDelete,
      );
  };
};

export const createStorageCleanup = (
  db: DbClient,
  path: string | null,
  owners: StorageOwner[],
  defer: boolean,
  collectFiles: (stopped: () => boolean) => Promise<void>,
) => {
  const retiredRows = defer ? createRetiredStorageCleanup(db, path, owners) : async () => {};
  const extensionIndexes = createExtensionIndexCleanup(db);
  const markers = createDependencyMarkerCleanup(db, () => invalidateMaintenance(path));
  const folderCopyCatalogs = createFolderCopyCatalogCleanup(db, path);
  const sweep = defer ? createDeferredDocumentSweep(db) : undefined;
  return {
    async prepare() {
      if (defer) return;
      await extensionIndexes(() => false);
      await markers(() => false);
      await folderCopyCatalogs(() => false);
      await pruneAllDocumentFiles(db);
      await collectFiles(() => false);
    },
    async run(stopped: () => boolean) {
      await retiredRows(stopped);
      await extensionIndexes(stopped);
      await markers(stopped);
      await folderCopyCatalogs(stopped);
      await sweep?.run(stopped);
      await collectFiles(stopped);
      await retainCurrentStorage(db, stopped);
    },
    async close() {
      await sweep?.close();
    },
  };
};

async function retainCurrentStorage(db: DbClient, stopped: () => boolean) {
  const before = new Date(Date.now() - RUN_RETENTION_MS).toISOString();
  const automation = createAutomationDBService(db);
  while (!stopped() && (await automation.pruneTerminalRuns(before, BATCH_SIZE)).length === BATCH_SIZE) {
    await Bun.sleep(0);
  }
  if (!stopped()) await compactStorageTombstones(db, stopped);
  if (!stopped()) await purgeStorageTombstones(db, stopped);
  if (!stopped()) await pruneStorageOperations(db, stopped);
}
