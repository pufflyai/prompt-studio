import { and, eq, gt } from "drizzle-orm";
import { type AssetReference, assetReferenceSchema } from "pstdio-api-contracts";
import type { StorageOwner } from "pstdio-sync";
import type { DbClient } from "../../db/connection.pglite";
import { assetTransfers, owners, storage_current_records, storage_ordered_operations } from "../../db/schemas.pg";
import { type AssetProof, dropAssetProof, findAssetProof, storeAssetProof } from "./asset-collection-proof";
import { advanceRecoveryProof, recoveryPoints } from "./asset-collection-recovery";
import { watchAssetCollectionRevision } from "./asset-collection-revision";
import { collectReferences } from "./asset-reference-scan";
import { withOrderedOwner } from "./ordered-journal";
import { decodeOrderedJson, type OrderedTransaction } from "./ordered-sql";
import { orderedOwnerJoinedCloud } from "./ordered-stream-state";
import { decodeProjectionValue } from "./record-projection-codec";
import { readCanonicalRecord } from "./retained-records";
import { storageOwnerWhere } from "./storage-owner-key";

const recordPage = 32;

export type AssetCollectionInput = { after: string; phase: "versions" | "transfers"; limit: number; cutoff: string };
export type AssetCollectionActions = {
  exclusively<T>(run: () => Promise<T>): Promise<T | undefined>;
  removeVersion(sha256: string): Promise<boolean>;
  removeTransfer(operationId: string, asset: AssetReference): Promise<{ removed: boolean; expire: boolean }>;
};

const pageCursor = (phase: "versions" | "transfers" | "proof", operation: string) =>
  `${phase}:${Buffer.from(operation).toString("base64url")}`;

const transferRows = (db: Pick<DbClient, "select">, ownerId: number, after: string, limit: number) =>
  db
    .select()
    .from(assetTransfers)
    .where(and(eq(assetTransfers.owner_id, ownerId), after ? gt(assetTransfers.operation_id, after) : undefined))
    .orderBy(assetTransfers.operation_id)
    .limit(limit);

const transferPage = async (
  tx: OrderedTransaction,
  ownerId: number,
  input: AssetCollectionInput,
  remove: AssetCollectionActions["removeTransfer"],
) => {
  const page = await transferRows(tx, ownerId, input.after, input.limit + 1);
  const items = page.slice(0, input.limit);
  const stale = items.filter((row) => row.created_at < input.cutoff);
  let removed = 0;
  for (const row of stale) {
    const { sha256, byteLength, mediaType } = row.expected;
    const result = await remove(row.operation_id, assetReferenceSchema.parse({ sha256, byteLength, mediaType }));
    if (result.removed) removed++;
    if (result.expire && !row.cancelled_at) {
      await tx
        .update(assetTransfers)
        .set({ cancelled_at: input.cutoff })
        .where(and(eq(assetTransfers.owner_id, ownerId), eq(assetTransfers.operation_id, row.operation_id)));
    }
  }
  return {
    examined: stale.length,
    removed,
    nextCursor: page.length > input.limit ? pageCursor("transfers", items.at(-1)!.operation_id) : null,
  };
};

const retainRecords = async (tx: OrderedTransaction, owner: StorageOwner, proof: AssetProof) => {
  const records = storage_current_records;
  const page = await tx
    .select()
    .from(records)
    .where(and(eq(records.owner_id, proof.ownerId), gt(records.record_id, proof.recordsAfter)))
    .orderBy(records.record_id)
    .limit(recordPage);
  for (const row of page) {
    collectReferences(decodeProjectionValue(row.asset), proof.candidates);
    collectReferences(decodeProjectionValue(row.value), proof.candidates);
    collectReferences(await readCanonicalRecord(tx, owner, row), proof.candidates);
    if (!proof.candidates.size) return true;
  }
  if (page.length < recordPage) return true;
  proof.recordsAfter = page.at(-1)!.record_id;
  return false;
};

const retainPending = async (db: DbClient, proof: AssetProof) => {
  const operations = storage_ordered_operations;
  const page = await db
    .select({ id: operations.operation_id, envelope: operations.envelope, admission: operations.admission })
    .from(operations)
    .where(and(eq(operations.owner_id, proof.ownerId), gt(operations.operation_id, proof.pendingAfter)))
    .orderBy(operations.operation_id)
    .limit(recordPage);
  for (const row of page) {
    if (row.envelope) collectReferences(decodeOrderedJson(row.envelope), proof.candidates, true);
    if (row.admission) collectReferences(decodeOrderedJson(row.admission), proof.candidates, true);
    if (!proof.candidates.size) return true;
  }
  if (page.length < recordPage) return true;
  proof.pendingAfter = page.at(-1)!.id;
  return false;
};

const hasUnverifiedSyncRoots = (state: typeof owners.$inferSelect) =>
  orderedOwnerJoinedCloud(state) || state.state_id !== null || state.receipt_root !== null;

const retainRecentTransfers = async (db: DbClient, proof: AssetProof) => {
  const rows = await transferRows(db, proof.ownerId, proof.transfersAfter, recordPage);
  for (const row of rows) {
    if (row.created_at >= proof.cutoff) {
      proof.candidates.delete(row.expected.sha256);
    }
  }
  if (!proof.candidates.size || rows.length < recordPage) return true;
  proof.transfersAfter = rows.at(-1)!.operation_id;
  return false;
};

const emptyPage = (nextCursor: string | null) => ({ examined: 0, removed: 0, nextCursor });
const blockedPage = () => ({ ...emptyPage(null), blocked: "unverified_sync_roots" as const });
const retryProof = (after: string) => emptyPage(pageCursor("proof", after));

const beginProof = async (db: DbClient, owner: StorageOwner, input: AssetCollectionInput) => {
  const watch = watchAssetCollectionRevision(owner.workbenchId);
  const revision = watch.current();
  let retained = false;
  try {
    const [state] = await db.select().from(owners).where(storageOwnerWhere(owner));
    if (!state) return { page: emptyPage(null) };
    if (hasUnverifiedSyncRoots(state)) return { page: blockedPage() };
    const page = await transferRows(db, state.id, input.after, input.limit + 1);
    const items = page.slice(0, input.limit);
    const candidates = new Set(items.map(({ expected }) => expected.sha256));
    const proof: AssetProof = {
      watch,
      revision,
      ownerId: state.id,
      after: input.after,
      limit: input.limit,
      cutoff: input.cutoff,
      candidates,
      examined: candidates.size,
      nextVersion: page.length > input.limit ? items.at(-1)?.operation_id : undefined,
      recordsAfter: "",
      pendingAfter: "",
      transfersAfter: "",
      stage: "records",
      touchedAt: Date.now(),
    };
    storeAssetProof(db, owner, proof);
    retained = true;
    return { proof };
  } finally {
    if (!retained) watch.close();
  }
};

const advanceProof = async (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  if (!proof.candidates.size) return true;
  if (proof.stage === "records") {
    if (!(await db.transaction((tx) => retainRecords(tx, owner, proof)))) return false;
    proof.stage = "pending";
  }
  if (proof.stage === "pending" && proof.candidates.size) {
    if (!(await retainPending(db, proof))) return false;
    proof.stage = "transfers";
  }
  if (proof.stage === "transfers" && proof.candidates.size) {
    if (!(await retainRecentTransfers(db, proof))) return false;
    proof.stage = "recovery";
  }
  return !proof.candidates.size || advanceRecoveryProof(db, owner, proof);
};

const reclaimAssetCandidates = async (proof: AssetProof, removeVersion: AssetCollectionActions["removeVersion"]) => {
  let removed = 0;
  for (const hash of proof.candidates) {
    if (await removeVersion(hash)) removed++;
  }
  return removed;
};

const reclaimVersionPage = (db: DbClient, owner: StorageOwner, proof: AssetProof, actions: AssetCollectionActions) =>
  withOrderedOwner(db, owner, async (_journal, tx) => {
    const [state] = await tx.select().from(owners).where(storageOwnerWhere(owner));
    if (!state) return emptyPage(null);
    if (hasUnverifiedSyncRoots(state)) return blockedPage();
    // Taking the publication fence increments the revision once. Any earlier
    // publication or replacement of a recovery point invalidates the scan.
    if (proof.closed || state.id !== proof.ownerId || proof.watch.current() !== proof.revision + 1)
      return retryProof(proof.after);
    if (
      proof.candidates.size &&
      JSON.stringify(await recoveryPoints(tx, owner, state.id)) !== JSON.stringify(proof.recoveryPoints)
    )
      return retryProof(proof.after);
    if (proof.recoveryBlocked) return { ...emptyPage(null), blocked: "unverified_recovery_roots" as const };
    const removed = await reclaimAssetCandidates(proof, actions.removeVersion);
    const nextCursor = proof.nextVersion ? pageCursor("versions", proof.nextVersion) : null;
    return {
      examined: proof.examined,
      removed,
      nextCursor: nextCursor ?? (proof.examined ? pageCursor("transfers", "") : null),
    };
  });

export const collectProvenAssetPage = async (
  db: DbClient,
  owner: StorageOwner,
  input: AssetCollectionInput,
  actions: AssetCollectionActions,
) => {
  if (input.phase === "transfers") {
    return actions.exclusively(() =>
      withOrderedOwner(db, owner, async (_journal, tx) => {
        const [state] = await tx.select().from(owners).where(storageOwnerWhere(owner));
        if (!state) return emptyPage(null);
        if (hasUnverifiedSyncRoots(state)) return blockedPage();
        return transferPage(tx, state.id, input, actions.removeTransfer);
      }),
    );
  }
  const saved = findAssetProof(db, owner, input.after, input.limit);
  const started = saved ? { proof: saved } : await beginProof(db, owner, input);
  const proof = started.proof;
  if (!proof) return started.page;
  if (proof.advancing) return retryProof(input.after);
  proof.advancing = true;
  let keep = false;
  try {
    if (!(await advanceProof(db, owner, proof))) {
      keep = true;
      return retryProof(input.after);
    }
    const result = await actions.exclusively(() => reclaimVersionPage(db, owner, proof, actions));
    keep = result === undefined;
    return result;
  } finally {
    proof.advancing = false;
    if (!keep) dropAssetProof(db, owner, proof);
  }
};
