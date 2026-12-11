import { createHash } from "node:crypto";
import { assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetReference, AssetTransfer, ExtensionAssetsApi } from "pstdio-api-contracts/extension-kernel";
import { createAssetBytesStorage } from "pstdio-storage";
import { requestHash } from "./identity";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

const hashBlob = async (source: Blob, signal?: AbortSignal) => {
  const hash = createHash("sha256");
  const reader = source.stream().getReader();
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) return hash.digest("hex");
      hash.update(value);
    }
  } finally {
    reader.releaseLock();
  }
};

const sameTransfer = (previous: AssetTransfer | undefined, expected: AssetReference) => {
  if (!previous) return;
  const old = previous.status === "complete" ? previous.asset : previous.expected;
  if (requestHash(old) !== requestHash(expected)) throw new Error("operation_id_reused");
  if (previous.status === "cancelled") throw new Error("Asset transfer was cancelled");
};

export const createSpaceAssets = (input: {
  owner: RecordsOwner;
  storageRoot: string;
  space: () => Promise<SpaceHandle>;
  cleanupSpace: () => Promise<SpaceHandle>;
  serial: <T>(key: string, run: () => Promise<T>) => Promise<T>;
}) => {
  const bytes = createAssetBytesStorage(input.storageRoot);
  const { ownerId, projectId, signal, space: selected } = input.owner;
  const owner = {
    workbenchId: projectId,
    extensionId: selected?.type === "private" ? `private:${requestHash([ownerId, selected.userId])}` : ownerId,
  };
  const receiptId = (id: string) => `asset:${ownerId}:${id}`;
  const getTransfer = async (operationId: string, cleanup = false) => {
    const handle = await (cleanup ? input.cleanupSpace() : input.space());
    await handle.store.durable();
    const staged = handle.store.staged(ownerId, operationId);
    if (staged?.assets?.[0]) {
      const expected = staged.assets[0];
      const result: AssetTransfer = staged.cancelled
        ? { status: "cancelled", operationId, expected }
        : { status: "staging", operationId, expected, uploadedByteLength: await bytes.progress(owner, operationId) };
      return result;
    }
    const stored = handle.store.outcome(receiptId(operationId));
    if (!stored || (stored.status !== "asset-complete" && stored.status !== "asset-cancelled")) return undefined;
    const asset = assetReferenceSchema.parse((stored.detail as { asset: unknown }).asset);
    const result: AssetTransfer =
      stored.status === "asset-complete"
        ? { status: "complete", operationId, asset }
        : { status: "cancelled", operationId, expected: asset };
    return result;
  };
  const stage = async ({ operationId, source }: { operationId: string; source: Blob }) => {
    if (!operationId || !(source instanceof Blob)) throw new Error("Asset staging requires an operation ID and Blob");
    return input.serial(`asset:${ownerId}:${operationId}`, async () => {
      signal?.throwIfAborted();
      const expected: AssetReference = {
        sha256: await hashBlob(source, signal),
        byteLength: source.size,
        mediaType: source.type || "application/octet-stream",
      };
      const previous = await getTransfer(operationId);
      sameTransfer(previous, expected);
      if (previous?.status === "complete") {
        await bytes.verify(owner, expected, signal);
        return expected;
      }
      const handle = await input.space();
      handle.store.commit({
        stagedAdd: [{ owner: ownerId, operation: operationId, expected: [expected.sha256], assets: [expected] }],
      });
      await handle.store.durable();
      const offset = await bytes.progress(owner, operationId);
      if (offset > source.size) throw new Error("Asset transfer exceeds its expected length");
      await bytes.append(owner, operationId, offset, source.slice(offset).stream(), signal);
      await bytes.publish(owner, operationId, expected, signal);
      handle.store.commit({
        stagedRemove: [{ owner: ownerId, operation: operationId }],
        outcomes: [{ save: receiptId(operationId), status: "asset-complete", detail: { asset: expected } }],
      });
      await handle.store.durable();
      return expected;
    });
  };
  const api: ExtensionAssetsApi = {
    stage,
    getTransfer,
    async cancel(operationId) {
      return input.serial(`asset:${ownerId}:${operationId}`, async () => {
        const transfer = await getTransfer(operationId, true);
        if (!transfer || transfer.status !== "staging") return transfer;
        const handle = await input.cleanupSpace();
        handle.store.commit({
          stagedRemove: [{ owner: ownerId, operation: operationId }],
          outcomes: [{ save: receiptId(operationId), status: "asset-cancelled", detail: { asset: transfer.expected } }],
        });
        await handle.store.durable();
        await bytes.removeTransfer(owner, operationId);
        return { status: "cancelled", operationId, expected: transfer.expected };
      });
    },
    async read(asset) {
      await input.space();
      return bytes.open(owner, assetReferenceSchema.parse(asset), signal);
    },
    async verifyComplete(assets) {
      await input.space();
      for (const asset of assets) await bytes.verify(owner, assetReferenceSchema.parse(asset), signal);
    },
  };
  return api;
};
