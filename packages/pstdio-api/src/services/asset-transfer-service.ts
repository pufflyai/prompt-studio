import { createHash, randomUUID } from "node:crypto";
import { type AssetOwner, type AssetReference, assetOwnerSchema, assetReferenceSchema } from "pstdio-api-contracts";
import type { createAssetTransfersDBService } from "pstdio-db";
import { AssetIntegrityError, type createAssetBytesStorage } from "pstdio-storage";
import { createAssetCollection } from "./asset-collection";
import { AssetTransferError } from "./asset-transfer-errors";
import { createAssetTransferOperations } from "./asset-transfer-operations";
import { createAssetTransferProjectRemoval } from "./asset-transfer-project-removal";
import { openAssetTransferSource } from "./asset-transfer-source";
import { createProjectWork } from "./project-work";

export { AssetTransferError } from "./asset-transfer-errors";

interface AssetTransferServiceDeps {
  transfers: ReturnType<typeof createAssetTransfersDBService>;
  bytes: ReturnType<typeof createAssetBytesStorage>;
  projectWork?: ReturnType<typeof createProjectWork>;
  now?: () => number;
  instructionRemovals?: { root: string; projectExists(projectId: string): Promise<boolean> };
}

const sameReference = (first: AssetReference, second: AssetReference) =>
  first.sha256 === second.sha256 && first.byteLength === second.byteLength && first.mediaType === second.mediaType;

// Process-mode commands supply the same stream operations through bounded reads across IPC.
type AssetStagingSource = Pick<Blob, "size" | "type" | "stream"> & {
  slice(offset: number): Pick<Blob, "stream">;
};

const createAssetVersionPublisher =
  (
    operations: ReturnType<typeof createAssetTransferOperations>,
    scoped: <Result>(
      owner: AssetOwner,
      signal: AbortSignal | undefined,
      action: (signal?: AbortSignal) => Promise<Result>,
    ) => Promise<Result>,
    verify: (owner: AssetOwner, assets: AssetReference[], signal?: AbortSignal) => Promise<void>,
  ) =>
  <Result>(owner: AssetOwner, asset: AssetReference, publish: () => Promise<Result>, signal?: AbortSignal) =>
    scoped(owner, signal, (active) =>
      operations.run(
        owner,
        randomUUID(),
        async (current) => {
          await verify(owner, [asset], current);
          current.throwIfAborted();
          return publish();
        },
        active,
      ),
    );
const hashAssetSource = async (source: AssetStagingSource, signal?: AbortSignal) => {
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
  return {
    sha256: hash.digest("hex"),
    byteLength: source.size,
    mediaType: source.type || "application/octet-stream",
  };
};

const createAssetRemovalBoundary = (deps: AssetTransferServiceDeps) => {
  const assets = createProjectWork();
  const removals =
    deps.instructionRemovals && createAssetTransferProjectRemoval({ ...deps, ...deps.instructionRemovals });
  return {
    run: <Result>(
      owner: AssetOwner,
      signal: AbortSignal | undefined,
      action: (signal?: AbortSignal) => Promise<Result>,
    ) =>
      assets.run(
        owner.workbenchId,
        (current) => (deps.projectWork ? deps.projectWork.run(owner.workbenchId, action, current) : action(current)),
        signal,
      ),
    recover: () => removals?.recover(),
    async retire<Result>(id: string, remove: (prepare: () => Promise<() => Promise<void>>) => Promise<Result>) {
      if (!removals) throw new Error("Instruction asset removal storage is unavailable.");
      assets.freeze(id);
      try {
        await assets.drain(id);
        return await remove(() => removals.prepare(id));
      } finally {
        assets.release(id);
      }
    },
  };
};

export const createAssetTransferService = (deps: AssetTransferServiceDeps) => {
  const operations = createAssetTransferOperations();
  const collect = createAssetCollection(deps, operations);
  const projectAssets = createAssetRemovalBoundary(deps);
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
  const begin = async (
    owner: AssetOwner,
    operationId: string,
    expected: AssetReference,
    signal?: AbortSignal,
    sessionInstruction?: true,
  ) => {
    assetOwnerSchema.parse(owner);
    assetReferenceSchema.parse(expected);
    // A cleared owner can reuse an operation ID. Its orphaned upload prefix belongs
    // to the removed identity; a retained metadata row alone permits resuming it.
    if (!(await deps.transfers.get(owner, operationId))) await deps.bytes.removeTransfer(owner, operationId);
    const record = await deps.transfers.begin(owner, operationId, expected, sessionInstruction);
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
    sessionInstruction?: true,
  ) =>
    operations.run(
      owner,
      operationId,
      async (signal) => {
        const transfer = await begin(owner, operationId, expected, signal, sessionInstruction);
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
    sessionInstruction?: true,
  ) => {
    const expected = await hashAssetSource(source, signal);
    await assertWriteLocations?.(deps.bytes.writeLocations(owner, operationId, expected.sha256));
    return receive(
      owner,
      operationId,
      expected,
      async (offset) => source.slice(offset).stream(),
      signal,
      sessionInstruction,
    );
  };
  const scoped = projectAssets.run;

  return {
    withVerifiedVersion: createAssetVersionPublisher(operations, scoped, verifyComplete),
    collect: (...[owner, input, signal]: Parameters<typeof collect>) =>
      scoped(owner, signal, (active) => collect(owner, input, active)),
    purgeOwner: (owner: AssetOwner, clear: () => Promise<boolean>, afterPurge?: () => Promise<void>) =>
      scoped(owner, undefined, () =>
        operations.retire(owner, async () => {
          if (await clear()) {
            await deps.bytes.purgeOwner(
              owner,
              async (hashes) =>
                new Set((await deps.transfers.sessionAssetPins(owner, hashes)).map(({ sha256 }) => sha256)),
            );
          }
          await afterPurge?.();
        }),
      ),
    removeProjectBytes: deps.bytes.removeProject,
    recoverProjectInstructionRemovals: projectAssets.recover,
    withProjectInstructionRemoval: projectAssets.retire,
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
    stageSessionInstructions: (
      owner: AssetOwner,
      source: AssetStagingSource,
      signal: AbortSignal | undefined,
      assertWriteLocations: (paths: readonly string[]) => Promise<void>,
    ) => scoped(owner, signal, (active) => stage(owner, randomUUID(), source, active, assertWriteLocations, true)),
    cancel,
    get,
    read,
    verifyComplete,
  };
};
