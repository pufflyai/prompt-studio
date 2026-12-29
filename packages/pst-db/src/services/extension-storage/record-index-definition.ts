import { isDeepStrictEqual } from "node:util";
import { eq } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import { validateIndexes } from "pst-sync/records";
import type { Json, StorageRecordIndex } from "pst-sync-contracts";
import type { DbClient } from "../../db/client";
import { owners } from "../../db/sqlite/tables";
import { derivedQueryChanges, rebuildDerivedQueryValues } from "./record-derived-fields";
import { decodeProjectionValue, encodeProjectionValue } from "./record-projection-codec";
import type { StorageDiagnostics } from "./storage-diagnostics";
import { ensureStorageOwner } from "./storage-owner-key";

// The declaration belongs to its owner. No per-view SQL objects or catalog tokens.
export const defineRecordIndexes = async (
  db: DbClient,
  owner: StorageOwner,
  definitions: StorageRecordIndex[],
  diagnostics?: StorageDiagnostics,
) => {
  validateIndexes(definitions);
  const desired = structuredClone(definitions);
  const encoded = Object.fromEntries(
    desired.map((index) => [
      index.name,
      encodeProjectionValue(index as unknown as Json) as unknown as StorageRecordIndex,
    ]),
  );
  await db.transaction(async (tx) => {
    const id = await ensureStorageOwner(tx, owner);
    const [row] = await tx.select({ definitions: owners.record_indexes }).from(owners).where(eq(owners.id, id));
    if (!row) throw Error("Missing record owner");
    if (isDeepStrictEqual(row.definitions, encoded)) return;
    const previous = Object.values(row.definitions).map(
      (value) => decodeProjectionValue(value as unknown as Json) as unknown as StorageRecordIndex,
    );
    await rebuildDerivedQueryValues(tx, owner, derivedQueryChanges(previous, desired), diagnostics);
    await tx.update(owners).set({ record_indexes: encoded }).where(eq(owners.id, id));
  });
};
