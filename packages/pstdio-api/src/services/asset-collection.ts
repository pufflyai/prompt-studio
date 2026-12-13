import { type AssetOwner, assetOwnerSchema } from "pstdio-api-contracts";
import type { AssetCollectionPage } from "pstdio-api-contracts/extension-kernel";
import type { createAssetTransfersDBService } from "pstdio-db";
import type { createAssetBytesStorage } from "pstdio-storage";
import type { createAssetTransferOperations } from "./asset-transfer-operations";

const collectionPosition = (cursor: string) => {
  if (cursor.startsWith("transfers:")) {
    const encoded = cursor.slice("transfers:".length);
    const after = Buffer.from(encoded, "base64url").toString("utf8");
    if (Buffer.from(after).toString("base64url") !== encoded) throw new Error("Invalid asset collection cursor.");
    return { after, phase: "transfers" as const };
  }
  const after = cursor.startsWith("proof:") ? cursor.slice("proof:".length) : cursor;
  if (after && !/^[a-f0-9]{64}$/.test(after)) throw new Error("Invalid asset collection cursor.");
  return { after, phase: "versions" as const };
};

export const createAssetCollection =
  (
    deps: {
      transfers: Pick<ReturnType<typeof createAssetTransfersDBService>, "collect">;
      bytes: Pick<ReturnType<typeof createAssetBytesStorage>, "removeUnreachableVersion" | "removeStaleTransfer">;
      now?: () => number;
    },
    operations: Pick<ReturnType<typeof createAssetTransferOperations>, "collect">,
  ) =>
  async (
    owner: AssetOwner,
    input: { cursor?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<AssetCollectionPage> => {
    assetOwnerSchema.parse(owner);
    const position = collectionPosition(input.cursor ?? "");
    const limit = input.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error("Choose an asset page size from 1 to 100.");
    const olderThan = (deps.now ?? Date.now)() - 24 * 60 * 60_000;
    signal?.throwIfAborted();
    const page = await deps.transfers.collect(
      owner,
      { ...position, limit, cutoff: new Date(olderThan).toISOString() },
      {
        exclusively: (run) => operations.collect(owner, run),
        removeVersion(hash) {
          signal?.throwIfAborted();
          return deps.bytes.removeUnreachableVersion(owner, hash, olderThan);
        },
        removeTransfer(operationId, asset) {
          signal?.throwIfAborted();
          return deps.bytes.removeStaleTransfer(owner, operationId, asset, olderThan);
        },
      },
    );
    return page ?? { examined: 0, removed: 0, nextCursor: input.cursor ?? null, blocked: "active_transfers" };
  };
