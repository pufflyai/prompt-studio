import { assetReferenceSchema } from "pst-api-contracts";
import { historicalExtensionId } from "pst-api-contracts/extension-host";
import type { AssetReference, AssetTransfer } from "pst-api-contracts/extension-kernel";
import { AssetIntegrityError, createAssetBytesStorage } from "pst-storage";
import { AssetTransferError } from "../asset-transfer-errors";
import type { SpaceAssetsInput } from "../records/assets";
import { requestHash } from "../records/identity";
import { missingAssetBytes, recordAssetByteOwner } from "./asset-identity";

const sameReference = (first: AssetReference, second: AssetReference) => requestHash(first) === requestHash(second);

/** Durable transfer metadata and ordered file/receipt repair inside one bound Records space. */
export const createAssetState = (
  input: SpaceAssetsInput,
  prepareFinish?: (asset: AssetReference, signal?: AbortSignal) => Promise<() => Promise<void>>,
) => {
  const { ownerId } = input.owner;
  const bytes = createAssetBytesStorage(input.storageRoot, historicalExtensionId);
  const owner = recordAssetByteOwner(input.owner);
  const receiptId = (id: string) => `asset:${ownerId}:${id}`;
  const metadata = async (id: string, cleanup = false) => {
    const handle = await (cleanup ? input.cleanupSpace() : input.space());
    await handle.store.durable();
    const staged = handle.store.staged(ownerId, id);
    if (staged?.assets?.[0])
      return {
        handle,
        asset: assetReferenceSchema.parse(staged.assets[0]),
        status: staged.cancelled ? "cancelled" : "staging",
      };
    const stored = handle.store.outcome(receiptId(id));
    if (!stored || !["asset-complete", "asset-cancelled"].includes(stored.status)) return;
    return {
      handle,
      asset: assetReferenceSchema.parse((stored.detail as { asset: unknown }).asset),
      status: stored.status === "asset-complete" ? "complete" : "cancelled",
    };
  };
  const finish = async (id: string, asset: AssetReference, signal?: AbortSignal) => {
    const fence = await prepareFinish?.(asset, signal);
    const handle = await input.space();
    await fence?.();
    signal?.throwIfAborted();
    handle.store.commit({
      stagedRemove: [{ owner: ownerId, operation: id }],
      outcomes: [{ save: receiptId(id), status: "asset-complete", detail: { asset } }],
    });
    await handle.store.durable();
    return { status: "complete" as const, operationId: id, asset };
  };
  const stage = async (id: string, expected: AssetReference) => {
    const handle = await input.space();
    handle.store.commit({
      stagedAdd: [{ owner: ownerId, operation: id, expected: [expected.sha256], assets: [expected] }],
    });
    await handle.store.durable();
  };
  const get = async (id: string, signal?: AbortSignal): Promise<AssetTransfer | undefined> => {
    const saved = await metadata(id);
    if (!saved) return;
    if (saved.status === "cancelled") {
      await bytes.removeTransfer(owner, id);
      return { status: "cancelled", operationId: id, expected: saved.asset };
    }
    let present = true;
    try {
      await bytes.verify(owner, saved.asset, signal);
    } catch (error) {
      if (error instanceof AssetIntegrityError)
        throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH", { cause: error });
      // A receipt still binds the operation to one asset after cache eviction.
      // Let the same bytes be staged again without treating corruption as absence.
      if (!missingAssetBytes(error)) throw error;
      present = false;
    }
    if (present) {
      // Publication can survive a crash before its same-space completion receipt.
      if (saved.status !== "complete") return finish(id, saved.asset, signal);
      await bytes.removeTransfer(owner, id);
      return { status: "complete", operationId: id, asset: saved.asset };
    }
    return {
      status: "staging",
      operationId: id,
      expected: saved.asset,
      uploadedByteLength: await bytes.progress(owner, id),
    };
  };
  const begin = async (id: string, expected: AssetReference, signal: AbortSignal) => {
    assetReferenceSchema.parse(expected);
    const previous = await metadata(id);
    if (previous && !sameReference(previous.asset, expected)) throw new AssetTransferError("ASSET_OPERATION_CONFLICT");
    if (!previous) {
      // An absent admission cannot authorize reusing orphaned bytes from a cleared owner.
      await bytes.removeTransfer(owner, id);
      await stage(id, expected);
    }
    return (await get(id, signal))!;
  };
  const cancel = async (id: string) => {
    const saved = await metadata(id, true);
    if (!saved) return;
    if (saved?.status === "complete") {
      await bytes.removeTransfer(owner, id);
      return { status: "complete" as const, operationId: id, asset: saved.asset };
    }
    if (saved.status === "staging") {
      // Local publication alone does not establish a completed relay admission.
      // Cancellation retires this intent while retaining every immutable version.
      saved.handle.store.commit({
        stagedRemove: [{ owner: ownerId, operation: id }],
        outcomes: [{ save: receiptId(id), status: "asset-cancelled", detail: { asset: saved.asset } }],
      });
      await saved.handle.store.durable();
    }
    await bytes.removeTransfer(owner, id);
    return { status: "cancelled" as const, operationId: id, expected: saved.asset };
  };
  return { owner, bytes, begin, get, finish, cancel };
};
