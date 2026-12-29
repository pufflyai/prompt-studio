import type { StorageOwner } from "pst-sync";
import type { StorageRecordIndex } from "pst-sync-contracts";
import type { DbClient } from "../../db/client";
import { defineRecordIndexes } from "./record-index-definition";

/** Extension declarations are metadata. */
export const installRecordIndexes = (
  db: DbClient,
  owners: { owner: StorageOwner; definitions: StorageRecordIndex[] }[],
  validate: () => void,
) =>
  db.transaction(async (tx) => {
    // Indexes describe the existing query projection. Importing an owner's history here
    // nests conversion in the catalog transaction and rolls every owner back on failure.
    for (const { owner, definitions } of owners) await defineRecordIndexes(tx, owner, definitions);
    validate();
  });
