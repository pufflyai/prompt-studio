import { and, type SQL, sql } from "drizzle-orm";
import { createAutomationDBService, RUN_RETENTION_MS } from "../services/automation/automation";
import { compactStorageTombstones } from "../services/extension-storage/compact-tombstones";
import { createDeferredDocumentSweep } from "../services/extension-storage/document-file-retention";
import { pruneStorageOperations } from "../services/extension-storage/prune-operations";
import { purgeStorageTombstones } from "../services/extension-storage/purge-tombstones";
import type { DbClient } from "./client";
import { deleteStorageDocuments } from "./delete-storage-documents";
import { createDependencyMarkerCleanup } from "./dependency-marker-upgrade";
import { createFolderCopyCatalogCleanup } from "./folder-copy-catalog-cleanup";
import { documents } from "./sqlite/tables/documents";

const BATCH_SIZE = 32;
const key = sql`(${documents.owner_id}, ${documents.key})`;
const address = (row: { ownerId: number; documentId: string }) => sql`(${row.ownerId}, ${row.documentId})`;

const removeRows = async (db: DbClient, filter: SQL, stopped: () => boolean) => {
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

    await deleteStorageDocuments(db, sql`${key} IN (${sql.join(batch.map(address), sql`, `)})`);
    after = address(batch.at(-1)!);
  }
  return false;
};

const legacyOwnerPrefix = '["pstdio.personal-history",';
const createRetiredStorageCleanup = (db: DbClient) => {
  let historyDone = false;
  return async (stopped: () => boolean) => {
    if (!historyDone)
      historyDone = await removeRows(
        db,
        sql`${documents.owner_id} IN (SELECT id FROM owners WHERE instr(extension_id, ${legacyOwnerPrefix})=1)`,
        stopped,
      );
  };
};

export const createStorageCleanup = (db: DbClient, collectFiles: (stopped: () => boolean) => Promise<void>) => {
  const retiredRows = createRetiredStorageCleanup(db);
  const markers = createDependencyMarkerCleanup(db);
  const folderCopyCatalogs = createFolderCopyCatalogCleanup(db);
  const sweep = createDeferredDocumentSweep(db);
  return {
    async run(stopped: () => boolean) {
      await retiredRows(stopped);
      await markers(stopped);
      await folderCopyCatalogs(stopped);
      await sweep.run(stopped);
      await collectFiles(stopped);
      await retainCurrentStorage(db, stopped);
    },
    async close() {
      await sweep.close();
    },
  };
};

export async function retainCurrentStorage(db: DbClient, stopped: () => boolean) {
  const before = new Date(Date.now() - RUN_RETENTION_MS).toISOString();
  const automation = createAutomationDBService(db);
  while (!stopped() && (await automation.pruneTerminalRuns(before, BATCH_SIZE)).length === BATCH_SIZE) {
    await Bun.sleep(0);
  }
  if (!stopped()) await compactStorageTombstones(db, stopped);
  if (!stopped()) await purgeStorageTombstones(db, stopped);
  if (!stopped()) await pruneStorageOperations(db, stopped);
}
