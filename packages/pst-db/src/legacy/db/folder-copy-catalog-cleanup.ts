import { inArray, sql } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { owners } from "../../db/schemas/owners";
import { invalidateMaintenance } from "../../db/startup-maintenance";

// Cloud folder copies (pstdio 0.47 to 0.50) kept one private catalog per project and account.
// The feature is gone and nothing reads these owners again.
const folderCopyCatalogPrefix = '["pstdio.folder-recovery.catalog-v1",';

/** Deletes the leftover catalog owners once per start; their documents and rows cascade. */
export const createFolderCopyCatalogCleanup = (db: DbClient, path: string | null) => {
  let done = false;
  return async (stopped: () => boolean) => {
    if (done || stopped()) return;
    const retired = await db
      .select({ id: owners.id })
      .from(owners)
      .where(sql`starts_with(${owners.extension_id}, ${folderCopyCatalogPrefix})`);
    if (stopped()) return;
    if (retired.length) {
      // Reclaim the space at the next maintenance, as for other retired storage.
      await invalidateMaintenance(path);
      await db.delete(owners).where(
        inArray(
          owners.id,
          retired.map(({ id }) => id),
        ),
      );
    }
    done = true;
  };
};
