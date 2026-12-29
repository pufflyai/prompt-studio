import { inArray, sql } from "drizzle-orm";
import type { DbClient } from "./client";
import { owners } from "./sqlite/tables/owners";

// Cloud folder copies (pstdio 0.47 to 0.50) kept one private catalog per project and account.
// The feature is gone and nothing reads these owners again.
export const folderCopyCatalogPrefix = '["pstdio.folder-recovery.catalog-v1",';

/** Deletes the leftover catalog owners once per start; their documents and rows cascade. */
export const createFolderCopyCatalogCleanup = (db: DbClient) => {
  let done = false;
  return async (stopped: () => boolean) => {
    if (done || stopped()) return;
    const retired = await db
      .select({ id: owners.id })
      .from(owners)
      .where(sql`instr(${owners.extension_id}, ${folderCopyCatalogPrefix})=1`);
    if (stopped()) return;
    if (retired.length) {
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
