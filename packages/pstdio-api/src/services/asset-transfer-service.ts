import { createHash } from "node:crypto";
import { type AssetOwner, type AssetReference, assetOwnerSchema, assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetCollectionPage } from "pstdio-api-contracts/extension-kernel";
import type { createAssetTransfersDBService } from "pstdio-db";
import { AssetIntegrityError, type createAssetBytesStorage } from "pstdio-storage";
import { AssetTransferError } from "./asset-transfer-errors";
import { createAssetTransferOperations } from "./asset-transfer-operations";
import { openAssetTransferSource } from "./asset-transfer-source";
import type { createProjectWork } from "./project-work";

export { AssetTransferError } from "./asset-transfer-errors";

interface AssetTransferServiceDeps {
  transfers: ReturnType<typeof createAssetTransfersDBService>;
  bytes: ReturnType<typeof createAssetBytesStorage>;
  projectWork?: ReturnType<typeof createProjectWork>;
  now?: () => number;
}

const sameReference = (first: AssetReference, second: AssetReference) =>
  first.sha256 === second.sha256 && first.byteLength === second.byteLength && first.mediaType === second.mediaType;

// Process-mode commands supply the same stream operations through bounded reads across IPC.
type AssetStagingSource = Pick<Blob, "size" | "type" | "stream"> & {
  slice(offset: number): Pick<Blob, "stream">;
};

const collectionPosition = (cursor: string) => {
  if (cursor.startsWith("transfers:")) {
    const encoded = cursor.slice("transfers:".length);
    const after = Buffer.from(encoded, "base64url").toString("utf8");
    if (Buffer.from(after).toString("base64url") !== encoded) throw new Error("Invalid asset collection cursor.");
    return { after, phase: "transfers" as const };
  }
  if (cursor && !/^[a-f0-9]{64}$/.test(cursor)) throw new Error("Invalid asset collection cursor.");
  return { after: cursor, phase: "versions" as const };
};

export const createAssetTransferService = (deps: AssetTransferServiceDeps) => {
  const operations = createAssetTransferOperations();
  const get = async (owner: AssetOwner, operationId: string, signal?: AbortSignal) => {
    assetOwnerSchema.parse(owner);
    const record = await deps.transfers.get(owner, operationId);
    if (!record) return null;
    if (record.cancelled_at) {
      await deps.bytes.removeTransfer(owner, operationId);
      return { status: "cancelled" as const, operationId, expected: record.expected };
    }
    try {
      await deps.bytes.verify(owner, record.expected, signal);
      return { status: "complete" as const, operationId, asset: record.expected };
    } catch (error) {
      if (error instanceof AssetIntegrityError)
        throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH", { cause: error });
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return {
      status: "staging" as const,
      operationId,
      expected: record.expected,
      uploadedByteLength: await deps.bytes.progress(owner, operationId),
    };
  };
  const requireTransfer = async (owner: AssetOwner, operationId: string, signal?: AbortSignal) => {
    const transfer = await get(owner, operationId, signal);
    if (!transfer) throw new AssetTransferError("ASSET_TRANSFER_NOT_FOUND");
    if (transfer.status === "cancelled") throw new AssetTransferError("ASSET_TRANSFER_CANCELLED");
    return transfer;
  };
  const begin = async (owner: AssetOwner, operationId: string, expected: AssetReference, signal?: AbortSignal) => {
    assetOwnerSchema.parse(owner);
    assetReferenceSchema.parse(expected);
    // A cleared owner can reuse an operation ID. Its orphaned upload prefix belongs
    // to the removed identity; a retained metadata row alone permits resuming it.
    if (!(await deps.transfers.get(owner, operationId))) await deps.bytes.removeTransfer(owner, operationId);
    const record = await deps.transfers.begin(owner, operationId, expected);
    if (!sameReference(record.expected, expected)) throw new AssetTransferError("ASSET_OPERATION_CONFLICT");
    return (await get(owner, operationId, signal))!;
  };
  const appendBytes = async (
    owner: AssetOwner,
    operationId: string,
    offset: number,
    data: ReadableStream<Uint8Array>,
    signal: AbortSignal,
  ) => {
    const transfer = await requireTransfer(owner, operationId, signal);
    if (transfer.status === "complete") return transfer;
    if (transfer.uploadedByteLength !== offset) throw new AssetTransferError("ASSET_OFFSET_MISMATCH");
    await deps.bytes.append(owner, operationId, offset, data, signal);
    return (await get(owner, operationId, signal))!;
  };
  const completeBytes = async (owner: AssetOwner, operationId: string, signal: AbortSignal) => {
    const transfer = await requireTransfer(owner, operationId, signal);
    if (transfer.status === "complete") {
      await deps.bytes.removeTransfer(owner, operationId);
      return transfer;
    }
    try {
      if (transfer.expected.byteLength === 0)
        await deps.bytes.append(owner, operationId, 0, new Blob([]).stream(), signal);
      await deps.bytes.publish(owner, operationId, transfer.expected, signal);
    } catch (error) {
      if (error instanceof AssetIntegrityError)
        throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH", { cause: error });
      throw error;
    }
    return { status: "complete" as const, operationId, asset: transfer.expected };
  };
  const append = (
    owner: AssetOwner,
    operationId: string,
    offset: number,
    data: ReadableStream<Uint8Array>,
    requestSignal?: AbortSignal,
  ) =>
    operations.run(
      owner,
      operationId,
      (signal) => appendBytes(owner, operationId, offset, data, signal),
      requestSignal,
    );
  const complete = (owner: AssetOwner, operationId: string, requestSignal?: AbortSignal) =>
    operations.run(owner, operationId, (signal) => completeBytes(owner, operationId, signal), requestSignal);
  const cancel = (owner: AssetOwner, operationId: string) =>
    operations.interrupt(owner, operationId, async () => {
      const transfer = await get(owner, operationId);
      if (!transfer || transfer.status === "cancelled") return transfer;
      if (transfer.status === "complete") {
        await deps.bytes.removeTransfer(owner, operationId);
        return transfer;
      }
      await deps.transfers.cancel(owner, operationId);
      await deps.bytes.removeTransfer(owner, operationId);
      return { status: "cancelled" as const, operationId, expected: transfer.expected };
    });
  const read = (owner: AssetOwner, asset: AssetReference, signal?: AbortSignal) => {
    assetOwnerSchema.parse(owner);
    assetReferenceSchema.parse(asset);
    return deps.bytes.open(owner, asset, signal);
  };
  const verifyComplete = async (owner: AssetOwner, assets: AssetReference[], signal?: AbortSignal) => {
    assetOwnerSchema.parse(owner);
    for (const asset of assets) await deps.bytes.verify(owner, assetReferenceSchema.parse(asset), signal);
  };
  const receive = (
    owner: AssetOwner,
    operationId: string,
    expected: AssetReference,
    source: (offset: number, signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>,
    requestSignal?: AbortSignal,
  ) =>
    operations.run(
      owner,
      operationId,
      async (signal) => {
        const transfer = await begin(owner, operationId, expected, signal);
        if (transfer.status === "cancelled") throw new AssetTransferError("ASSET_TRANSFER_CANCELLED");
        if (transfer.status === "staging") {
          const offset = transfer.uploadedByteLength;
          const stream = await openAssetTransferSource(source, offset, signal);
          await appendBytes(owner, operationId, offset, stream, signal);
        }
        return (await completeBytes(owner, operationId, signal)).asset;
      },
      requestSignal,
    );
  const stage = async (
    owner: AssetOwner,
    operationId: string,
    source: AssetStagingSource,
    signal?: AbortSignal,
    assertWriteLocations?: (paths: readonly string[]) => Promise<void>,
  ) => {
    const hash = createHash("sha256");
    const reader = source.stream().getReader();
    const abort = () => {
      void reader.cancel(signal?.reason).catch(() => undefined);
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      while (true) {
        signal?.throwIfAborted();
        const chunk = await reader.read();
        signal?.throwIfAborted();
        if (chunk.done) break;
        hash.update(chunk.value);
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      reader.releaseLock();
    }
    const expected = {
      sha256: hash.digest("hex"),
      byteLength: source.size,
      mediaType: source.type || "application/octet-stream",
    };
    await assertWriteLocations?.(deps.bytes.writeLocations(owner, operationId, expected.sha256));
    return receive(owner, operationId, expected, async (offset) => source.slice(offset).stream(), signal);
  };
  const scoped = <Result>(
    owner: AssetOwner,
    signal: AbortSignal | undefined,
    action: (signal?: AbortSignal) => Promise<Result>,
  ) => (deps.projectWork ? deps.projectWork.run(owner.workbenchId, action, signal) : action(signal));

  const collect = (
    owner: AssetOwner,
    input: { cursor?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<AssetCollectionPage> =>
    scoped(owner, signal, async (active) => {
      assetOwnerSchema.parse(owner);
      const position = collectionPosition(input.cursor ?? "");
      const limit = input.limit ?? 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new Error("Choose an asset page size from 1 to 100.");
      const olderThan = (deps.now ?? Date.now)() - 24 * 60 * 60_000;
      const page = await operations.collect(owner, () => {
        active?.throwIfAborted();
        return deps.transfers.collect(
          owner,
          { ...position, limit, cutoff: new Date(olderThan).toISOString() },
          {
            removeVersion(hash) {
              active?.throwIfAborted();
              return deps.bytes.removeUnreachableVersion(owner, hash, olderThan);
            },
            removeTransfer(operationId, asset) {
              active?.throwIfAborted();
              return deps.bytes.removeStaleTransfer(owner, operationId, asset, olderThan);
            },
          },
        );
      });
      return page ?? { examined: 0, removed: 0, nextCursor: input.cursor ?? null, blocked: "active_transfers" };
    });

  return {
    collect,
    removeProjectBytes: deps.bytes.removeProject,
    begin: (owner: AssetOwner, id: string, asset: AssetReference, signal?: AbortSignal) =>
      scoped(owner, signal, (active) =>
        operations.run(owner, id, (current) => begin(owner, id, asset, current), active),
      ),
    append: (owner: AssetOwner, id: string, offset: number, source: ReadableStream<Uint8Array>, signal?: AbortSignal) =>
      scoped(owner, signal, (active) => append(owner, id, offset, source, active)),
    complete: (owner: AssetOwner, id: string, signal?: AbortSignal) =>
      scoped(owner, signal, (active) => complete(owner, id, active)),
    receive: (...[owner, id, asset, source, signal]: Parameters<typeof receive>) =>
      scoped(owner, signal, (active) => receive(owner, id, asset, source, active)),
    stage: (...[owner, id, source, signal, assertWriteLocations]: Parameters<typeof stage>) =>
      scoped(owner, signal, (active) => stage(owner, id, source, active, assertWriteLocations)),
    cancel,
    get,
    read,
    verifyComplete,
  };
};
