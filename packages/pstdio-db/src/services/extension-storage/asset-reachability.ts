import { and, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { type AssetReference, assetReferenceSchema } from "pstdio-api-contracts";
import type { StorageOwner } from "pstdio-sync";
import type { DbClient } from "../../db/connection.pglite";
import {
  assetTransfers,
  owners,
  recovery_point_owners,
  session_instruction_files,
  sessions,
  storage_current_records,
  storage_ordered_operations,
} from "../../db/schemas.pg";
import { type AssetProof, dropAssetProof, findAssetProof, storeAssetProof } from "./asset-collection-proof";
import { watchAssetCollectionRevision } from "./asset-collection-revision";
import { collectReferences } from "./asset-reference-scan";
import { withOrderedOwner } from "./ordered-journal";
import { decodeOrderedJson, type OrderedTransaction } from "./ordered-sql";
import { orderedOwnerJoinedCloud } from "./ordered-stream-state";
import { decodeProjectionValue } from "./record-projection-codec";
import { decodeRecovery } from "./recovery-content";
import type { RecoveryRecord } from "./recovery-edits";
import { recoveryFilesFor } from "./recovery-files";
import { readCanonicalRecord } from "./retained-records";
import { ensureStorageOwner, storageOwnerWhere } from "./storage-owner-key";

const recordPage = 32;
const deferredRecoveryBytes = 512 * 1_024;
const retainedAssetKey = "retainedSessionAsset";
const retainedAssetTransfer = sql`${assetTransfers.expected} ? ${retainedAssetKey}`;
export const extensionAssetTransfer = sql`NOT (${retainedAssetTransfer})`;

export type AssetCollectionInput = { after: string; phase: "versions" | "transfers"; limit: number; cutoff: string };
export type AssetCollectionActions = {
  exclusively<T>(run: () => Promise<T>): Promise<T | undefined>;
  removeVersion(sha256: string): Promise<boolean>;
  removeTransfer(operationId: string, asset: AssetReference): Promise<{ removed: boolean; expire: boolean }>;
};

const transferCursor = (operation: string) => `transfers:${Buffer.from(operation).toString("base64url")}`;

const transferPage = async (
  tx: OrderedTransaction,
  ownerId: number,
  input: AssetCollectionInput,
  remove: AssetCollectionActions["removeTransfer"],
) => {
  const page = await tx
    .select()
    .from(assetTransfers)
    .where(
      and(
        eq(assetTransfers.owner_id, ownerId),
        extensionAssetTransfer,
        lt(assetTransfers.created_at, input.cutoff),
        input.after ? gt(assetTransfers.operation_id, input.after) : undefined,
      ),
    )
    .orderBy(assetTransfers.operation_id)
    .limit(input.limit + 1);
  const items = page.slice(0, input.limit);
  let removed = 0;
  for (const row of items) {
    const result = await remove(row.operation_id, assetReferenceSchema.parse(row.expected));
    if (result.removed) removed++;
    if (result.expire && !row.cancelled_at) {
      await tx
        .update(assetTransfers)
        .set({ cancelled_at: input.cutoff })
        .where(and(eq(assetTransfers.owner_id, ownerId), eq(assetTransfers.operation_id, row.operation_id)));
    }
  }
  return {
    examined: items.length,
    removed,
    nextCursor: page.length > input.limit ? transferCursor(items.at(-1)!.operation_id) : null,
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

const recoveryPoints = (db: Pick<DbClient, "select">, owner: StorageOwner, ownerId: number) => {
  const points = recovery_point_owners;
  return db
    .select({ hours: points.hours, sha256: points.sha256, bytes: points.bytes })
    .from(points)
    .where(and(eq(points.project_id, owner.workbenchId), eq(points.owner_id, ownerId)))
    .orderBy(points.hours);
};

const retainRecovery = async (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  const { candidates } = proof;
  for (const point of proof.recoveryPoints ?? []) {
    if (!candidates.size) break;
    const files = await recoveryFilesFor(db).read(owner.workbenchId, point.hours, point);
    const records = await decodeRecovery<RecoveryRecord[]>(files.records);
    if (!Array.isArray(records)) throw new Error("The owner's recovery records are unreadable.");
    collectReferences(records, candidates);
  }
};

const hasUnverifiedSyncRoots = (state: typeof owners.$inferSelect) =>
  orderedOwnerJoinedCloud(state) || state.state_id !== null || state.receipt_root !== null;

const candidateDigest = sql<string>`${assetTransfers.expected}->>'sha256'`;
const retainTransfersAndSessions = async (
  tx: OrderedTransaction,
  owner: StorageOwner,
  ownerId: number,
  cutoff: string,
  candidates: Set<string>,
) => {
  if (!candidates.size) return;
  const digests = [...candidates];
  const recent = await tx
    .selectDistinct({ sha256: candidateDigest })
    .from(assetTransfers)
    .where(
      and(
        eq(assetTransfers.owner_id, ownerId),
        extensionAssetTransfer,
        gte(assetTransfers.created_at, cutoff),
        inArray(candidateDigest, digests),
      ),
    );
  for (const { sha256 } of recent) candidates.delete(sha256);
  if (!candidates.size) return;
  const sessionPins = await sessionAssetPins(tx, owner, [...candidates]);
  for (const { sha256 } of sessionPins) candidates.delete(sha256);
};

const emptyPage = (nextCursor: string | null) => ({ examined: 0, removed: 0, nextCursor });
const blockedPage = () => ({ ...emptyPage(null), blocked: "unverified_sync_roots" as const });
const retryProof = (after: string) => emptyPage(`proof:${after}`);

const beginProof = async (db: DbClient, owner: StorageOwner, input: AssetCollectionInput) => {
  const watch = watchAssetCollectionRevision(owner.workbenchId);
  const revision = watch.current();
  let retained = false;
  try {
    const [state] = await db.select().from(owners).where(storageOwnerWhere(owner));
    if (!state) return { page: emptyPage(null) };
    if (hasUnverifiedSyncRoots(state)) return { page: blockedPage() };
    const page = await db
      .selectDistinct({ sha256: candidateDigest })
      .from(assetTransfers)
      .where(and(eq(assetTransfers.owner_id, state.id), sql`${candidateDigest} > ${input.after}`))
      .orderBy(candidateDigest)
      .limit(input.limit + 1);
    const items = page.slice(0, input.limit);
    const proof: AssetProof = {
      watch,
      revision,
      ownerId: state.id,
      after: input.after,
      limit: input.limit,
      cutoff: input.cutoff,
      candidates: new Set(items.map(({ sha256 }) => sha256)),
      examined: items.length,
      nextVersion: page.length > input.limit ? items.at(-1)?.sha256 : undefined,
      recordsAfter: "",
      pendingAfter: "",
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

let pendingRecovery = Promise.resolve();
const advanceProof = async (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  if (!proof.candidates.size) return true;
  if (proof.stage === "records") {
    if (!(await db.transaction((tx) => retainRecords(tx, owner, proof)))) return false;
    proof.stage = "pending";
  }
  if (proof.stage === "pending" && proof.candidates.size) {
    if (!(await retainPending(db, proof))) return false;
    proof.stage = "recovery";
  }
  if (!proof.candidates.size) return true;
  proof.recoveryPoints ??= await recoveryPoints(db, owner, proof.ownerId);
  if (!proof.recovery && proof.recoveryPoints.some(({ bytes }) => bytes > deferredRecoveryBytes)) {
    const recovery: NonNullable<AssetProof["recovery"]> = { settled: false };
    proof.recovery = recovery;
    pendingRecovery = pendingRecovery
      .then(async () => {
        if (!proof.closed) await retainRecovery(db, owner, proof);
      })
      .then(
        () => {
          recovery.settled = true;
        },
        (error: unknown) => {
          recovery.error = error;
          recovery.settled = true;
        },
      );
  }
  if (proof.recovery) {
    if (proof.recovery.error) throw proof.recovery.error;
    return proof.recovery.settled;
  }
  await retainRecovery(db, owner, proof);
  return true;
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
    await retainTransfersAndSessions(tx, owner, state.id, proof.cutoff, proof.candidates);
    let removed = 0;
    for (const hash of proof.candidates) {
      if (!(await actions.removeVersion(hash))) continue;
      removed++;
      await tx
        .delete(assetTransfers)
        .where(and(eq(assetTransfers.owner_id, state.id), retainedAssetTransfer, eq(candidateDigest, hash)));
    }
    if (proof.nextVersion) return { examined: proof.examined, removed, nextCursor: proof.nextVersion };
    const [oldTransfer] = await tx
      .select({ id: assetTransfers.operation_id })
      .from(assetTransfers)
      .where(
        and(eq(assetTransfers.owner_id, state.id), extensionAssetTransfer, lt(assetTransfers.created_at, proof.cutoff)),
      )
      .limit(1);
    return { examined: proof.examined, removed, nextCursor: oldTransfer ? transferCursor("") : null };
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
