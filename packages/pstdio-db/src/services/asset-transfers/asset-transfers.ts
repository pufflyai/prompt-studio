import { and, eq, isNull } from "drizzle-orm";
import { type AssetOwner, type AssetReference, assetReferenceSchema } from "pstdio-api-contracts";
import type { DbClient } from "../../db/connection.pglite";
import { assetTransfers } from "../../db/schemas.pg";
import {
  type AssetCollectionActions,
  type AssetCollectionInput,
  collectProvenAssetPage,
  extensionAssetTransfer,
  sessionAssetPins,
} from "../extension-storage/asset-reachability";
import { lockStorageProject } from "../extension-storage/native-record-projection";
import { ensureStorageOwner, storageOwnerKey } from "../extension-storage/storage-owner-key";
import { listProjectInstructionTransfers } from "./session-instruction-transfers";

const matches = (owner: AssetOwner, operationId: string) =>
  and(
    eq(assetTransfers.owner_id, storageOwnerKey(owner)),
    eq(assetTransfers.operation_id, operationId),
    extensionAssetTransfer,
  );

export const createAssetTransfersDBService = (db: DbClient) => {
  const get = async (owner: AssetOwner, operationId: string) => {
    const rows = await db.select().from(assetTransfers).where(matches(owner, operationId));
    if (!rows[0]) return null;
    const { owner_id, expected, ...row } = rows[0];
    const { sessionInstruction: _internal, ...reference } = expected as AssetReference & { sessionInstruction?: true };
    return {
      project_id: owner.workbenchId,
      extension_id: owner.extensionId,
      ...row,
      expected: assetReferenceSchema.parse(reference),
    };
  };
  const begin = async (owner: AssetOwner, operationId: string, expected: AssetReference, sessionInstruction?: true) => {
    const reference = assetReferenceSchema.parse(expected);
    const stored = sessionInstruction ? { ...reference, sessionInstruction } : reference;
    await db.transaction(async (tx) => {
      await lockStorageProject(tx, owner.workbenchId);
      const ownerId = await ensureStorageOwner(tx, owner);
      await tx
        .insert(assetTransfers)
        .values({
          owner_id: ownerId,
          operation_id: operationId,
          expected: stored,
          created_at: new Date().toISOString(),
        })
        .onConflictDoNothing();
    });
    return (await get(owner, operationId))!;
  };
  const cancel = async (owner: AssetOwner, operationId: string) => {
    await db
      .update(assetTransfers)
      .set({ cancelled_at: new Date().toISOString() })
      .where(and(matches(owner, operationId), isNull(assetTransfers.cancelled_at)));
    return get(owner, operationId);
  };
  return {
    begin,
    get,
    cancel,
    sessionAssetPins: (owner: AssetOwner, digests: string[]) => sessionAssetPins(db, owner, digests),
    collect: (owner: AssetOwner, input: AssetCollectionInput, actions: AssetCollectionActions) =>
      collectProvenAssetPage(db, owner, input, actions),
    listProjectInstructionTransfers: (projectId: string, after?: { ownerId: number; operationId: string }) =>
      listProjectInstructionTransfers(db, projectId, after),
  };
};
