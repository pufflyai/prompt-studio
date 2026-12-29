import { and, eq, not, sql } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { board_views, files, preferences } from "../../../db/schemas.pg";
import { assertStorageOwnerAdmitted } from "../../../db/storage-admission";
import { indexNodeFilesFor } from "../../../services/extension-storage/index-node-files";
import { listBoardDefaults } from "../board-views/board-defaults";
import { clearOwnerDocuments } from "../extension-storage/clear-documents";
import { pruneAllDocumentFiles } from "../extension-storage/document-file-retention";
import { lockStorageProject } from "../extension-storage/native-record-projection";
import { pruneRecoveryProject } from "../extension-storage/recovery-file-retention";
import { getExtensionStorageOwner, hasOtherStorageProvider } from "../extension-storage/storage-owner";

const instancePreferences = (instanceId: string) =>
  and(
    eq(preferences.scope, "project"),
    eq(preferences.scope_id, instanceId),
    sql`(starts_with(${preferences.key}, 'setting:') OR starts_with(${preferences.key}, 'skill:') OR starts_with(${preferences.key}, 'automation:'))`,
  );

export const createExtensionUserDataDBService = (db: DbClient) => {
  const deleteForInstance = async (extensionInstanceId: string) => {
    const { result, cleared } = await db.transaction(async (tx) => {
      let cleared: Awaited<ReturnType<typeof getExtensionStorageOwner>> = null;
      const owner = await getExtensionStorageOwner(tx, extensionInstanceId);
      if (owner) {
        assertStorageOwnerAdmitted(db, owner);
        await lockStorageProject(tx, owner.workbenchId);
      }
      let boardDefaults: Awaited<ReturnType<typeof listBoardDefaults>> = [];
      let boardViews: Array<typeof board_views.$inferSelect> = [];
      let ownedFiles: Array<typeof files.$inferSelect> = [];
      if (owner && !(await hasOtherStorageProvider(tx, owner, extensionInstanceId))) {
        boardDefaults = (await listBoardDefaults(tx, owner.workbenchId)).filter(
          (row) => row.extension_id === owner.extensionId,
        );
        boardViews = await tx
          .delete(board_views)
          .where(and(eq(board_views.project_id, owner.workbenchId), eq(board_views.extension_id, owner.extensionId)))
          .returning();
        // Keep ownership until the API removes bytes and rows. A failed cleanup
        // can then retry from these canonical rows without a second journal.
        ownedFiles = await tx
          .select()
          .from(files)
          .where(and(eq(files.project_id, owner.workbenchId), eq(files.owner, owner.extensionId)));
        await clearOwnerDocuments(tx, owner);
        await tx
          .delete(preferences)
          // Device automation policy outlives tool data and retained run history.
          .where(
            and(
              eq(preferences.project_id, owner.workbenchId),
              eq(preferences.extension_id, owner.extensionId),
              not(eq(preferences.key, "automation-disabled")),
            ),
          );
        cleared = owner;
      }
      await tx.delete(preferences).where(instancePreferences(extensionInstanceId));
      return { result: { boardViews, boardDefaults, files: ownedFiles }, cleared };
    });
    // Index node files leave only after the rows naming them are gone.
    if (cleared) {
      await indexNodeFilesFor(db).removeOwner(cleared);
      await pruneRecoveryProject(db, cleared.workbenchId);
      await pruneAllDocumentFiles(db, cleared.workbenchId);
    }
    return { ...result, clearedOwner: cleared };
  };

  return { deleteForInstance };
};
