import { and, eq } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { DbClient } from "../../db/client";
import { owners as recordOwners } from "../../db/sqlite/tables";
import { documents } from "../../db/sqlite/tables/documents";
import { ensureFileDocument } from "./document-file-persistence";
import { documentFilesFor } from "./document-files";
import { lockStorageProject } from "./native-record-projection";
import { storageOwnerKey } from "./storage-owner-key";

type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

const ownerWhere = (owner: StorageOwner) => and(eq(recordOwners.id, storageOwnerKey(owner)));

/** Locks the owner's projection row, which serializes its record writes, and returns its revision. */
export const lockRecordOwner = async (tx: Transaction, owner: StorageOwner) => {
  await lockStorageProject(tx, owner.workbenchId);
  const [locked] = await tx
    .select({ revision: recordOwners.revision, kind: documents.kind })
    .from(recordOwners)
    .innerJoin(documents, and(eq(documents.owner_id, recordOwners.id), eq(documents.key, "records")))
    .where(ownerWhere(owner));
  if (locked) {
    if (locked.kind === "room") throw new Error("A private editor room cannot be opened as a shared document");
    return locked.revision;
  }
  await ensureFileDocument(tx, documentFilesFor(tx), { owner, key: "records", kind: "local" });
  const [row] = await tx.select({ revision: recordOwners.revision }).from(recordOwners).where(ownerWhere(owner));
  return row!.revision;
};
