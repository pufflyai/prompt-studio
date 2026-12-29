import { eq } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import {
  canonicalJson,
  type Json,
  type StorageRecordIndex,
  type StorageRecordQueries,
  type StorageRecordQuery,
} from "pst-sync-contracts";
import type { DbClient } from "../../db/client";
import { owners } from "../../db/sqlite/tables";
import { assertStorageOwnerAdmitted } from "../../db/storage-admission";
import { defineRecordIndexes } from "./record-index-definition";
import { readProjectedRecords } from "./record-point-queries";
import { decodeProjectionValue } from "./record-projection-codec";
import { sqliteAggregate, sqlitePage } from "./sqlite-record-queries";
import type { StorageDiagnostics } from "./storage-diagnostics";
import { storageOwnerKey } from "./storage-owner-key";

export { listProjectedRecords, readProjectedRecords, readProjectedRevisions } from "./record-point-queries";

type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

// Take one snapshot of all declarations for this query and its dependencies.
async function catalog(db: DbClient, tx: Transaction, owner: StorageOwner) {
  const [row] = await tx
    .select({ id: owners.id, revision: owners.revision, definitions: owners.record_indexes })
    .from(owners)
    .where(eq(owners.id, storageOwnerKey(owner)));
  const getIndex = async (name: string) => {
    const encoded = row && Object.getOwnPropertyDescriptor(row.definitions, name)?.value;
    if (!encoded) throw Error("Storage index not installed: " + name);
    return decodeProjectionValue(encoded) as unknown as StorageRecordIndex;
  };
  const getRevision = async (identities = false) => {
    const digest = new Bun.CryptoHasher("sha256")
      .update(canonicalJson(row?.definitions as unknown as Json))
      .digest("hex");
    const revision = `${row?.id}:${row?.revision}:${digest}`;
    if (!identities) return revision;
    const coreOwner = { ...owner, extensionId: "pstdio" };
    assertStorageOwnerAdmitted(db, coreOwner);
    const [core] = await tx
      .select({ id: owners.id, current: owners.revision, projected: owners.numbers_revision })
      .from(owners)
      .where(eq(owners.id, storageOwnerKey(coreOwner)));
    if (core && core.current !== core.projected)
      throw Error("Resource identity projection is stale; upgrade before reading");
    return `${revision}:${core?.id ?? 0}:${core?.projected ?? 0}`;
  };
  return { getIndex, getRevision };
}
export function createRecordQueries(db: DbClient, owner: StorageOwner, diagnostics?: StorageDiagnostics) {
  const queryIn = async (tx: Transaction, query: StorageRecordQuery) => {
    const { getIndex, getRevision } = await catalog(db, tx, owner);
    return sqlitePage(tx, owner, query, getIndex, getRevision, diagnostics);
  };
  const api: StorageRecordQueries = {
    defineIndexes: (definitions) => defineRecordIndexes(db, owner, definitions, diagnostics),
    query: (query) => db.transaction((tx) => queryIn(tx, query)),
    aggregate: (input) => {
      const query = structuredClone(input);
      return db.transaction(async (tx) => {
        const { getIndex, getRevision } = await catalog(db, tx, owner);
        return sqliteAggregate(tx, owner, query, getIndex, getRevision);
      });
    },
    readMany: async (ids) => {
      if (ids.length > 100) throw Error("A batch can read at most 100 records");
      return readProjectedRecords(db, owner, ids);
    },
  };
  return { ...api, queryIn };
}
