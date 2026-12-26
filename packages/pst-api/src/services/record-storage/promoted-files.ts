import { eq, sql } from "drizzle-orm";
import { assetReferenceSchema } from "pst-api-contracts";
import { historicalExtensionId } from "pst-api-contracts/extension-host";
import { createSqliteCoreServices, files, meta, type SqliteDbClient } from "pst-db/sqlite";
import { adoptExtensionAsset, createAssetBytesStorage } from "pst-storage";
import { storageRecordId } from "pst-sync/records";
import { z } from "zod";
import { requestHash } from "../records/identity";
import type { RecordsService } from "../records/types";

const prefix = "upgrade:promoted-file:";
const countKey = "upgrade:promoted-count";
const matching = sql`${meta.key} GLOB ${`${prefix}*`}`;
const countReceipts = (db: SqliteDbClient) =>
  db.select({ n: sql<number>`count(*)` }).from(meta).where(matching).get()!.n;
const keyFor = (id: string) => prefix + requestHash(id);
const receiptSchema = z.strictObject({
  id: z.string().min(1),
  projectId: z.string().min(1),
  ownerId: z.string().min(1),
  digest: z.string(),
});
const payload = z.strictObject({
  name: z.string(),
  mimeType: z.string().nullable(),
  scopeType: z.string(),
  scopeId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  $asset: assetReferenceSchema,
});

const progress = z.discriminatedUnion("state", [
  z.strictObject({ signature: z.string(), state: z.literal("staging") }),
  z.strictObject({ signature: z.string(), state: z.literal("ready"), count: z.number().int().positive() }),
]);
const readProgress = (db: SqliteDbClient) => {
  const marker = db.select().from(meta).where(eq(meta.key, countKey)).get();
  const status = marker && progress.parse(marker.value);
  const count = countReceipts(db);
  if (status?.state !== "staging" && (status?.count ?? 0) !== count)
    throw new Error("Incomplete extension file receipts");
  return status;
};

const fileId = (db: SqliteDbClient, itemId: string) => {
  const [, id] = z.tuple([z.literal("blob-file"), z.string().min(1)]).parse(JSON.parse(itemId));
  if (
    storageRecordId(["blob-file"], id) !== itemId ||
    db.select({ id: files.id }).from(files).where(eq(files.id, id)).get()
  )
    throw new Error("Conflicting legacy extension file identity");
  return id;
};

// A changed source invalidates the entire work list. Otherwise check the
// existing receipts against every visible row without rewriting a verified copy.
export const createPromotedFileStage = (db: SqliteDbClient, owners: unknown) => {
  const signature = requestHash(owners);
  let status = readProgress(db);
  if (status && status.signature !== signature) {
    db.transaction((tx) => {
      tx.delete(meta).where(matching).run();
      tx.delete(meta).where(eq(meta.key, countKey)).run();
    });
    status = undefined;
  }
  const { projects } = createSqliteCoreServices(db);
  let count = 0;
  const plan = (root: string, projectId: string) => {
    const bytes = createAssetBytesStorage(root, historicalExtensionId);
    const active = projects.get(projectId) !== null;
    return async (ownerId: string, itemId: string, value: unknown) => {
      // Recovery reads each receipt through the live Records owner after the switch.
      if (!active) throw new Error("Cannot promote a legacy extension file for an inactive project");
      const id = fileId(db, itemId);
      const file = payload.parse(value);
      await bytes.verify({ workbenchId: projectId, extensionId: ownerId }, file.$asset);
      const receipt = { projectId, ownerId, id, digest: requestHash([projectId, ownerId, id, file]) };
      const key = keyFor(id);
      const previous = db.select().from(meta).where(eq(meta.key, key)).get();
      if (previous) {
        if (requestHash(receiptSchema.parse(previous.value)) !== requestHash(receipt))
          throw new Error("Conflicting legacy extension file receipt");
      } else {
        if (status?.state === "ready") throw new Error("Missing extension file receipt");
        if (!status) {
          status = { signature, state: "staging" };
          db.insert(meta).values({ key: countKey, value: status }).run();
        }
        db.insert(meta).values({ key, value: receipt }).run();
      }
      count++;
    };
  };
  const seal = () => {
    if (countReceipts(db) !== count || (status && !count)) throw new Error("Conflicting extension file receipts");
    if (status?.state === "staging")
      db.update(meta)
        .set({ value: { signature, state: "ready", count } })
        .where(eq(meta.key, countKey))
        .run();
  };
  return { plan, seal };
};

// Run under the SQLite writer before any project or relay opens to callers.
// Keep the original asset intact for rollback and existing ordered operations.
export const recoverPromotedFiles = async (db: SqliteDbClient, records: RecordsService, root: string) => {
  const bytes = createAssetBytesStorage(root, historicalExtensionId);
  const status = readProgress(db);
  if (!status) return;
  if (status.state !== "ready") throw new Error("Incomplete extension file receipts");
  let remaining = status.count;
  while (remaining > 0) {
    const receipt = db.select().from(meta).where(matching).limit(1).get();
    if (!receipt) throw new Error("Missing extension file receipt");
    const { projectId, ownerId, id, digest } = receiptSchema.parse(receipt.value);
    const itemId = storageRecordId(["blob-file"], id);
    const record = await records.forOwner({ projectId, ownerId }).get(itemId);
    const file = payload.parse(record?.value);
    if (receipt.key !== keyFor(id) || requestHash([projectId, ownerId, id, file]) !== digest)
      throw new Error("Legacy extension file changed before import");
    const asset = file.$asset;
    const storagePath = await adoptExtensionAsset(root, projectId, id, asset, () =>
      bytes.open({ workbenchId: projectId, extensionId: ownerId }, asset),
    );
    db.transaction((tx) => {
      tx.insert(files)
        .values({
          id,
          owner: ownerId,
          project_id: projectId,
          scope: JSON.stringify([file.scopeType, file.scopeId]),
          file_name: file.name,
          mime_type: file.mimeType,
          file_kind: "extension",
          hash: asset.sha256,
          size_bytes: asset.byteLength,
          storage_path: storagePath,
          created_at: file.createdAt,
          updated_at: file.updatedAt,
        })
        .run();
      tx.delete(meta).where(eq(meta.key, receipt.key)).run();
      if (remaining === 1) tx.delete(meta).where(eq(meta.key, countKey)).run();
      else
        tx.update(meta)
          .set({ value: { ...status, count: remaining - 1 } })
          .where(eq(meta.key, countKey))
          .run();
    });
    remaining--;
  }
};
