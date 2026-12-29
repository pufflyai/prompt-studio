import { and, eq } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import { coreOwnerId, resourceNumbersDocumentId } from "pst-sync/records";
import { runDocumentTransaction } from "../legacy/services/extension-storage/document-persistence";
import { ensureOrderedOwner } from "../legacy/services/extension-storage/ordered-owner";
import { createOrderedWriter, readOrderedRecords } from "../legacy/services/extension-storage/ordered-writer";
import { storageOwnerKey } from "../legacy/services/extension-storage/storage-owner-key";
import {
  legacyNumberBatches,
  numberEditBatches,
  planResourceNumberBatch,
  saveResourceNumberEdits,
} from "../legacy/services/resource-number-upgrade";
import type { DbClient } from "./connection.pglite";
import { retainLegacyNumberHistory } from "./legacy-number-history";
import { prepareLegacyNumberInput } from "./legacy-number-input";
import { rebuildLegacyNumberProjection } from "./legacy-number-projection";
import { documents as storage_documents } from "./schemas/documents";

/** Admit local old number documents before any service can observe the project. */
export const convertLegacyNumbers = async (
  db: DbClient,
  database: string,
  owner: StorageOwner,
  signal?: AbortSignal,
) => {
  if (owner.extensionId !== coreOwnerId) return;
  const where = and(
    eq(storage_documents.owner_id, storageOwnerKey(owner)),
    eq(storage_documents.key, resourceNumbersDocumentId),
  );
  if (!(await db.select({ id: storage_documents.key }).from(storage_documents).where(where)).length) return;
  const loaded = await db.transaction((tx) =>
    runDocumentTransaction(
      tx,
      {
        owner,
        address: {
          workbench_id: owner.workbenchId,
          extension_id: owner.extensionId,
          document_id: resourceNumbersDocumentId,
        },
      },
      async () => {},
    ),
  );

  try {
    const archive = await prepareLegacyNumberInput(db, database, owner);
    await rebuildLegacyNumberProjection(db, owner, signal);
    await ensureOrderedOwner(db, owner);
    const { commit } = createOrderedWriter(db, owner);
    const records = { readMany: (ids: string[]) => readOrderedRecords(db, owner, ids) };
    for (const batch of legacyNumberBatches(loaded.document)) {
      signal?.throwIfAborted();
      for (const edits of numberEditBatches(await planResourceNumberBatch(records, batch))) {
        signal?.throwIfAborted();
        await saveResourceNumberEdits({ commit }, edits);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    await retainLegacyNumberHistory(db, owner, loaded.document, signal);
    signal?.throwIfAborted();
    await archive();
    await db.delete(storage_documents).where(where);
  } finally {
    loaded.document.destroy();
  }
};
