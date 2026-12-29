import { eq } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import { coreOwnerId } from "pst-sync/records";
import type { DbClient } from "../../db/client";
import { owners, resource_numbers } from "../../db/sqlite/tables";
import { storageOwnerWhere } from "./storage-owner-key";

type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
export const clearOwnerDocuments = async (tx: Transaction, owner: StorageOwner) => {
  if (owner.extensionId === coreOwnerId)
    await tx.delete(resource_numbers).where(eq(resource_numbers.project_id, owner.workbenchId));
  // Cascades clear operations, records and documents. Installed declarations survive the reset.
  const [previous] = await tx
    .delete(owners)
    .where(storageOwnerWhere(owner))
    .returning({ definitions: owners.record_indexes });
  if (previous && Object.keys(previous.definitions).length)
    await tx
      .insert(owners)
      .values({ project_id: owner.workbenchId, extension_id: owner.extensionId, record_indexes: previous.definitions });
};
