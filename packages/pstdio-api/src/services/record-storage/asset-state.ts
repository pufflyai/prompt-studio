import { assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetReference, AssetTransfer } from "pstdio-api-contracts/extension-kernel";
import { AssetIntegrityError, createAssetBytesStorage } from "pstdio-storage";
import { AssetTransferError } from "../asset-transfer-errors";
import type { SpaceAssetsInput } from "../records/assets";
import { requestHash } from "../records/identity";

const missing = (error: unknown) => ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");
const sameReference = (first: AssetReference, second: AssetReference) => requestHash(first) === requestHash(second);

/** Durable transfer metadata and ordered file/receipt repair inside one bound Records space. */
export const createAssetState = (input: SpaceAssetsInput) => {
  const { ownerId, projectId, space: selected } = input.owner;
  const bytes = createAssetBytesStorage(input.storageRoot);
  const owner = {
    workbenchId: projectId,
    extensionId: selected?.type === "private" ? `private:${requestHash([ownerId, selected.userId])}` : ownerId,
  };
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
  const finish = async (id: string, asset: AssetReference, cleanup = false) => {
    const handle = await (cleanup ? input.cleanupSpace() : input.space());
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
  const get = async (id: string, signal?: AbortSignal, cleanup = false): Promise<AssetTransfer | undefined> => {
    const saved = await metadata(id, cleanup);
    if (!saved) return;
    if (saved.status === "cancelled") {
      await bytes.removeTransfer(owner, id);
      return { status: "cancelled", operationId: id, expected: saved.asset };
    }
    try {
      await bytes.verify(owner, saved.asset, signal);
      // Publication can survive a crash before its same-space completion receipt.
      if (saved.status !== "complete") return finish(id, saved.asset, cleanup);
      await bytes.removeTransfer(owner, id);
      return { status: "complete", operationId: id, asset: saved.asset };
    } catch (error) {
      if (error instanceof AssetIntegrityError)
        throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH", { cause: error });
      if (!missing(error) || saved.status === "complete") throw error;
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
      try {
        await bytes.verify(owner, saved.asset);
        return finish(id, saved.asset, true);
      } catch (error) {
        if (!(error instanceof AssetIntegrityError) && !missing(error)) throw error;
      }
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
