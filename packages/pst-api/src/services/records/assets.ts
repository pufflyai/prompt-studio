import { createHash } from "node:crypto";
import { assetReferenceSchema } from "pst-api-contracts";
import type { AssetReference, ExtensionAssetsApi } from "pst-api-contracts/extension-kernel";
import { AssetIntegrityError } from "pst-storage";
import { AssetTransferError } from "../asset-transfer-errors";
import type { createAssetTransferOperations } from "../asset-transfer-operations";
import { openAssetTransferSource } from "../asset-transfer-source";
import { prepareAssetBinding, type SpaceAssetBinding } from "../record-storage/asset-binding";
import { createAssetState } from "../record-storage/asset-state";
import type { AssetStagingSource, RecordAssetTransfers } from "../record-storage/asset-types";
import { ownByteStream } from "../record-storage/owned-byte-stream";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

export interface SpaceAssetsInput {
  owner: RecordsOwner;
  storageRoot: string;
  space: () => Promise<SpaceHandle>;
  cleanupSpace: () => Promise<SpaceHandle>;
  serial: <T>(key: string, run: () => Promise<T>) => Promise<T>;
  operations: ReturnType<typeof createAssetTransferOperations>;
  transport?: () => Promise<SpaceAssetBinding | undefined>;
  admitCleanup?: () => void;
  cleanupSerial?: <T>(key: string, run: () => Promise<T>) => Promise<T>;
}
const hashSource = async (source: AssetStagingSource, signal: AbortSignal) => {
  const hash = createHash("sha256");
  const reader = source.stream().getReader();
  const abort = () => {
    void reader.cancel(signal.reason).catch(() => {});
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return hash.digest("hex");
      hash.update(value);
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
};
const requireStaging = (transfer: Awaited<ReturnType<RecordAssetTransfers["get"]>>) => {
  if (!transfer) throw new AssetTransferError("ASSET_TRANSFER_NOT_FOUND");
  if (transfer.status === "cancelled") throw new AssetTransferError("ASSET_TRANSFER_CANCELLED");
  return transfer;
};

export const createSpaceAssetTransfers = (input: SpaceAssetsInput): RecordAssetTransfers => {
  const state = createAssetState(input, async (asset, signal) => {
    const prepared = await prepareAssetBinding(input, [asset], signal, "upload");
    return prepared.check;
  });
  const combined = (request?: AbortSignal) => {
    const signals = [input.owner.signal, request].filter((signal): signal is AbortSignal => !!signal);
    return signals.length ? AbortSignal.any(signals) : undefined;
  };
  const run = <T>(id: string, work: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal) => {
    if (typeof id !== "string" || !id) return Promise.reject<T>(new Error("An asset operation ID is required"));
    return input.operations.run(
      state.owner,
      id,
      (active) => input.serial(`asset:${input.owner.ownerId}:${id}`, () => work(active)),
      combined(signal),
    );
  };
  const append = async (id: string, offset: number, source: ReadableStream<Uint8Array>, signal: AbortSignal) => {
    try {
      const transfer = requireStaging(await state.get(id, signal));
      if (transfer.status === "complete") {
        await source.cancel();
        return transfer;
      }
      if (!Number.isSafeInteger(offset) || offset < 0 || transfer.uploadedByteLength !== offset)
        throw new AssetTransferError("ASSET_OFFSET_MISMATCH");
      let received = offset;
      const bounded = source.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(bytes, controller) {
            received += bytes.byteLength;
            if (received > transfer.expected.byteLength) throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH");
            controller.enqueue(bytes);
          },
        }),
        { signal },
      );
      await state.bytes.append(state.owner, id, offset, bounded, signal);
      return requireStaging(await state.get(id, signal));
    } catch (error) {
      if (!source.locked) await source.cancel(error).catch(() => {});
      throw error;
    }
  };
  const complete = async (id: string, signal: AbortSignal) => {
    const transfer = requireStaging(await state.get(id, signal));
    if (transfer.status === "complete") {
      const prepared = await prepareAssetBinding(input, [transfer.asset], signal, "upload");
      await input.space();
      await prepared.check();
      return transfer;
    }
    if (transfer.uploadedByteLength !== transfer.expected.byteLength)
      throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH");
    try {
      if (!transfer.expected.byteLength) await state.bytes.append(state.owner, id, 0, new Blob([]).stream(), signal);
      await state.bytes.publish(state.owner, id, transfer.expected, signal);
    } catch (error) {
      if (error instanceof AssetIntegrityError)
        throw new AssetTransferError("ASSET_INTEGRITY_MISMATCH", { cause: error });
      throw error;
    }
    signal.throwIfAborted();
    return state.finish(id, transfer.expected, signal);
  };
  const receive = async (
    id: string,
    expected: AssetReference,
    open: Parameters<RecordAssetTransfers["receive"]>[2],
    signal: AbortSignal,
  ) => {
    const transfer = requireStaging(await state.begin(id, expected, signal));
    if (transfer.status === "staging") {
      const source = await openAssetTransferSource(open, transfer.uploadedByteLength, signal);
      await append(id, transfer.uploadedByteLength, source, signal);
    }
    return (await complete(id, signal)).asset;
  };
  const read = async (asset: AssetReference, signal?: AbortSignal) => {
    const handle = await input.space();
    const prepared = await prepareAssetBinding(input, [asset], combined(signal), "local");
    await prepared.check();
    const active = prepared.signal;
    const source = await state.bytes.open(state.owner, assetReferenceSchema.parse(asset), active);
    let owned: ReturnType<typeof ownByteStream> | undefined;
    owned = ownByteStream(source, {
      signal: active,
      release: () => {
        if (owned) handle.disposers.delete(owned.close);
      },
    });
    if (!owned.ended()) handle.disposers.add(owned.close);
    return owned.stream;
  };
  return {
    begin: (id, asset, signal) => run(id, (active) => state.begin(id, asset, active), signal),
    get: (id, signal) => run(id, (active) => state.get(id, active), signal),
    append: (id, offset, source, signal) =>
      run(id, (active) => append(id, offset, source, active), signal).catch(async (error) => {
        if (!source.locked) await source.cancel(error).catch(() => {});
        throw error;
      }),
    complete: (id, signal) => run(id, (active) => complete(id, active), signal),
    cancel: (id) => {
      try {
        input.admitCleanup?.();
      } catch (error) {
        return Promise.reject(error);
      }
      return input.operations.interrupt(state.owner, id, () =>
        (input.cleanupSerial ?? input.serial)(`asset:${input.owner.ownerId}:${id}`, () => state.cancel(id)),
      );
    },
    receive: (id, asset, open, signal) => run(id, (active) => receive(id, asset, open, active), signal),
    stage: (id, source, signal, assertWritable) =>
      run(
        id,
        async (active) => {
          const expected = assetReferenceSchema.parse({
            sha256: await hashSource(source, active),
            byteLength: source.size,
            mediaType: source.type || "application/octet-stream",
          });
          await assertWritable?.();
          active.throwIfAborted();
          return receive(id, expected, async (offset) => source.slice(offset).stream(), active);
        },
        signal,
      ),
    read,
    async verifyComplete(assets, signal) {
      await input.space();
      for (const asset of assets) {
        const reader = (await read(asset, signal)).getReader();
        try {
          while (!(await reader.read()).done) {}
        } finally {
          reader.releaseLock();
        }
      }
      const prepared = await prepareAssetBinding(input, assets, combined(signal), "upload");
      await prepared.check();
    },
  };
};

/** The extension object exposes only the approved 0.7 assets API. */
export const createSpaceAssets = (input: SpaceAssetsInput): ExtensionAssetsApi => {
  const transfers = createSpaceAssetTransfers(input);
  return {
    async stage({ operationId, source }) {
      // The worker validates the Blob and exposes offset reads over IPC. The host
      // hashes that stream and verifies the resumed upload before publishing it.
      if (
        !source ||
        !Number.isSafeInteger(source.size) ||
        source.size < 0 ||
        typeof source.type !== "string" ||
        typeof source.stream !== "function" ||
        typeof source.slice !== "function"
      )
        throw new Error("Asset staging requires a Blob source");
      try {
        return await transfers.stage(operationId, source);
      } catch (error) {
        if (error instanceof AssetTransferError && error.code === "ASSET_OPERATION_CONFLICT")
          throw new Error("operation_id_reused", { cause: error });
        if (error instanceof AssetTransferError && error.code === "ASSET_TRANSFER_CANCELLED")
          throw new Error("Asset transfer was cancelled", { cause: error });
        throw error;
      }
    },
    getTransfer: transfers.get,
    cancel: transfers.cancel,
    read: transfers.read,
    verifyComplete: transfers.verifyComplete,
  };
};
