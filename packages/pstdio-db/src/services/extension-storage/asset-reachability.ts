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
import { withOrderedOwner } from "./ordered-journal";
import { decodeOrderedJson, type OrderedTransaction } from "./ordered-sql";
import { orderedOwnerJoinedCloud } from "./ordered-stream-state";
import { decodeProjectionValue } from "./record-projection-codec";
import { decodeRecovery } from "./recovery-content";
import type { RecoveryRecord } from "./recovery-edits";
import { recoveryFilesFor } from "./recovery-files";
import { readCanonicalRecord } from "./retained-records";
import { ensureStorageOwner, storageOwnerWhere } from "./storage-owner-key";

const recordPage = 250;
const retainedAssetKey = "retainedSessionAsset";
const retainedAssetTransfer = sql`${assetTransfers.expected} ? ${retainedAssetKey}`;
export const extensionAssetTransfer = sql`NOT (${retainedAssetTransfer})`;

export type AssetCollectionInput = { after: string; phase: "versions" | "transfers"; limit: number; cutoff: string };
export type AssetCollectionActions = {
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

const collectReferences = (value: unknown, candidates: Set<string>, orderedChanges = false) => {
  const pending = [value];
  while (pending.length && candidates.size) {
    const next = pending.pop();
    if (!next || typeof next !== "object") continue;
    // Authored saves split objects into leaf changes before publication. Their
    // digest field still pins the bytes even when no whole reference is present.
    if (orderedChanges) {
      const change = next as { path?: unknown; set?: unknown };
      if (Array.isArray(change.path) && change.path.at(-1) === "sha256" && typeof change.set === "string")
        candidates.delete(change.set);
    }
    const parsed = assetReferenceSchema.safeParse(next);
    if (parsed.success) candidates.delete(parsed.data.sha256);
    for (const child of Object.values(next)) pending.push(child);
  }
};

const retainRecords = async (tx: OrderedTransaction, owner: StorageOwner, ownerId: number, candidates: Set<string>) => {
  const records = storage_current_records;
  let after = "";
  while (candidates.size) {
    const page = await tx
      .select()
      .from(records)
      .where(and(eq(records.owner_id, ownerId), gt(records.record_id, after)))
      .orderBy(records.record_id)
      .limit(recordPage);
    for (const row of page) {
      collectReferences(decodeProjectionValue(row.asset), candidates);
      collectReferences(decodeProjectionValue(row.value), candidates);
      collectReferences(await readCanonicalRecord(tx, owner, row), candidates);
    }
    if (page.length < recordPage) break;
    after = page.at(-1)!.record_id;
  }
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

const retainPending = async (tx: OrderedTransaction, ownerId: number, candidates: Set<string>) => {
  const operations = storage_ordered_operations;
  let after = "";
  while (candidates.size) {
    const page = await tx
      .select({ id: operations.operation_id, envelope: operations.envelope, admission: operations.admission })
      .from(operations)
      .where(
        and(
          eq(operations.owner_id, ownerId),
          gt(operations.operation_id, after),
          sql`(${operations.envelope} IS NOT NULL OR ${operations.admission} IS NOT NULL)`,
        ),
      )
      .orderBy(operations.operation_id)
      .limit(recordPage);
    for (const row of page) {
      if (row.envelope) collectReferences(decodeOrderedJson(row.envelope), candidates, true);
      if (row.admission) collectReferences(decodeOrderedJson(row.admission), candidates, true);
    }
    if (page.length < recordPage) break;
    after = page.at(-1)!.id;
  }
};

const retainRecovery = async (
  db: DbClient,
  tx: OrderedTransaction,
  owner: StorageOwner,
  ownerId: number,
  candidates: Set<string>,
) => {
  const points = await tx.select().from(recovery_point_owners).where(eq(recovery_point_owners.owner_id, ownerId));
  for (const point of points) {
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
const retainReachableVersions = async (
  db: DbClient,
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
  await retainRecords(tx, owner, ownerId, candidates);
  await retainPending(tx, ownerId, candidates);
  await retainRecovery(db, tx, owner, ownerId, candidates);
};

/** Hold the same transaction fence used by record publication while testing and removing a bounded asset page. */
export const collectProvenAssetPage = async (
  db: DbClient,
  owner: StorageOwner,
  input: AssetCollectionInput,
  actions: AssetCollectionActions,
) =>
  withOrderedOwner(db, owner, async (_journal, tx) => {
    const [state] = await tx.select().from(owners).where(storageOwnerWhere(owner));
    if (!state) return { examined: 0, removed: 0, nextCursor: null };
    // Cloud checkpoints and retained receipt graphs must be proved before reclaiming bytes from a synced owner.
    if (hasUnverifiedSyncRoots(state))
      return { examined: 0, removed: 0, nextCursor: null, blocked: "unverified_sync_roots" as const };
    if (input.phase === "transfers") return transferPage(tx, state.id, input, actions.removeTransfer);
    const page = await tx
      .selectDistinct({ sha256: candidateDigest })
      .from(assetTransfers)
      .where(and(eq(assetTransfers.owner_id, state.id), sql`${candidateDigest} > ${input.after}`))
      .orderBy(candidateDigest)
      .limit(input.limit + 1);
    const items = page.slice(0, input.limit);
    const candidates = new Set(items.map((item) => item.sha256));
    await retainReachableVersions(db, tx, owner, state.id, input.cutoff, candidates);
    let removed = 0;
    for (const hash of candidates) {
      if (!(await actions.removeVersion(hash))) continue;
      removed++;
      await tx
        .delete(assetTransfers)
        .where(and(eq(assetTransfers.owner_id, state.id), retainedAssetTransfer, eq(candidateDigest, hash)));
    }
    if (page.length > input.limit) return { examined: items.length, removed, nextCursor: items.at(-1)!.sha256 };
    const [oldTransfer] = await tx
      .select({ id: assetTransfers.operation_id })
      .from(assetTransfers)
      .where(
        and(eq(assetTransfers.owner_id, state.id), extensionAssetTransfer, lt(assetTransfers.created_at, input.cutoff)),
      )
      .limit(1);
    return { examined: items.length, removed, nextCursor: oldTransfer ? transferCursor("") : null };
  });
