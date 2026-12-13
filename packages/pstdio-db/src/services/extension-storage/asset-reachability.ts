import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { type AssetReference, assetReferenceSchema } from "pstdio-api-contracts";
import type { StorageOwner } from "pstdio-sync";
import type { DbClient } from "../../db/connection.pglite";
import {
  assetTransfers,
  owners,
  session_instruction_files,
  sessions,
  storage_current_records,
  storage_ordered_operations,
} from "../../db/schemas.pg";
import { type AssetProof, dropAssetProof, findAssetProof, storeAssetProof } from "./asset-collection-proof";
import { advanceRecoveryProof, recoveryPoints } from "./asset-collection-recovery";
import { watchAssetCollectionRevision } from "./asset-collection-revision";
import { collectReferences } from "./asset-reference-scan";
import { withOrderedOwner } from "./ordered-journal";
import { decodeOrderedJson, type OrderedTransaction } from "./ordered-sql";
import { orderedOwnerJoinedCloud } from "./ordered-stream-state";
import { decodeProjectionValue } from "./record-projection-codec";
import { readCanonicalRecord } from "./retained-records";
import { ensureStorageOwner, storageOwnerWhere } from "./storage-owner-key";

const recordPage = 32;
const retainedAssetKey = "retainedSessionAsset";
const retainedAssetTransfer = sql`${assetTransfers.expected} ? ${retainedAssetKey}`;
export const extensionAssetTransfer = sql`NOT (${retainedAssetTransfer})`;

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
  const stale = items.filter((row) => row.created_at < input.cutoff && !isRetainedTransfer(row.expected));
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

const pinDigest = sql<string>`${session_instruction_files.asset}->>'sha256'`;
const sessionOwner = (owner: StorageOwner) =>
  and(eq(sessions.project_id, owner.workbenchId), eq(session_instruction_files.extension_id, owner.extensionId));

export const sessionAssetPins = (db: Pick<DbClient, "selectDistinct">, owner: StorageOwner, digests: string[]) =>
  db
    .selectDistinct({ sha256: pinDigest })
    .from(session_instruction_files)
    .innerJoin(sessions, eq(sessions.id, session_instruction_files.session_id))
    .where(and(sessionOwner(owner), inArray(pinDigest, digests)));

// Owner deletion drops transfer IDs. Leave only fresh internal candidates for bytes a session still pins.
export const rememberSessionAssetsAfterOwnerClear = async (tx: OrderedTransaction, owner: StorageOwner) => {
  const candidates = tx
    .selectDistinct({ asset: session_instruction_files.asset })
    .from(session_instruction_files)
    .innerJoin(sessions, eq(sessions.id, session_instruction_files.session_id))
    .where(sessionOwner(owner))
    .as("pinned");
  if (!(await tx.select({ asset: candidates.asset }).from(candidates).limit(1)).length) return;
  const ownerId = await ensureStorageOwner(tx, owner);
  const timestamp = new Date().toISOString();
  await tx.insert(assetTransfers).select(
    tx
      .select({
        owner_id: sql<number>`${ownerId}`.as("owner_id"),
        operation_id: sql<string>`gen_random_uuid()::text`.as("operation_id"),
        expected: sql<AssetReference>`${candidates.asset} || jsonb_build_object(${retainedAssetKey}::text, true)`.as(
          "expected",
        ),
        cancelled_at: sql<null>`NULL`.as("cancelled_at"),
        created_at: sql<string>`${timestamp}`.as("created_at"),
      })
      .from(candidates),
  );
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

const isRetainedTransfer = (asset: AssetReference) => retainedAssetKey in asset;

const retainRecentTransfers = async (db: DbClient, proof: AssetProof) => {
  const rows = await transferRows(db, proof.ownerId, proof.transfersAfter, recordPage);
  for (const row of rows) {
    if (row.created_at >= proof.cutoff && !isRetainedTransfer(row.expected)) {
      proof.candidates.delete(row.expected.sha256);
    }
  }
  if (!proof.candidates.size || rows.length < recordPage) return true;
  proof.transfersAfter = rows.at(-1)!.operation_id;
  return false;
};

const retainSessionPins = async (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  const after = proof.sessionsAfter;
  const page = await db
    .select({ id: sessions.id, createdAt: sessions.created_at, asset: session_instruction_files.asset })
    .from(sessions)
    .leftJoin(
      session_instruction_files,
      and(
        eq(sessions.id, session_instruction_files.session_id),
        eq(session_instruction_files.extension_id, owner.extensionId),
      ),
    )
    .where(
      and(
        eq(sessions.project_id, owner.workbenchId),
        after ? sql`(${sessions.created_at}, ${sessions.id}) > (${after.createdAt}, ${after.id})` : undefined,
      ),
    )
    .orderBy(sessions.created_at, sessions.id)
    .limit(recordPage);
  for (const row of page) {
    if (row.asset) proof.candidates.delete(row.asset.sha256);
  }
  if (!proof.candidates.size || page.length < recordPage) return true;
  const { id, createdAt } = page.at(-1)!;
  proof.sessionsAfter = { id, createdAt };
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
      retiredTransfers: items.filter((row) => isRetainedTransfer(row.expected)),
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
    proof.stage = "sessions";
  }
  if (proof.stage === "sessions" && proof.candidates.size) {
    if (!(await retainSessionPins(db, owner, proof))) return false;
    proof.stage = "recovery";
  }
  return !proof.candidates.size || advanceRecoveryProof(db, owner, proof);
};

const reclaimAssetCandidates = async (
  tx: OrderedTransaction,
  ownerId: number,
  proof: AssetProof,
  removeVersion: AssetCollectionActions["removeVersion"],
) => {
  const reclaimed = new Set<string>();
  for (const hash of proof.candidates) {
    if (await removeVersion(hash)) reclaimed.add(hash);
  }
  const markers = proof.retiredTransfers.filter(({ expected }) => reclaimed.has(expected.sha256));
  if (markers.length) {
    await tx.delete(assetTransfers).where(
      and(
        eq(assetTransfers.owner_id, ownerId),
        inArray(
          assetTransfers.operation_id,
          markers.map(({ operation_id }) => operation_id),
        ),
      ),
    );
  }
  return reclaimed.size;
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
    const removed = await reclaimAssetCandidates(tx, state.id, proof, actions.removeVersion);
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
