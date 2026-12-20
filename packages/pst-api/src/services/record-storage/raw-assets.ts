import { assetReferenceSchema } from "pstdio-api-contracts";
import { historicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { AssetByteDomain } from "pstdio-records";
import type { RecordsAssetReferences } from "pstdio-records-sync";
import { createAssetBytesStorage } from "pstdio-storage";
import type { AssetStore } from "pstdio-sync";
import type { Asset } from "pstdio-sync-contracts";
import { openAssetTransferSource } from "../asset-transfer-source";
import type { SpaceAssetsInput } from "../records/assets";
import { assertOwner, requestHash } from "../records/identity";
import type { RecordsOwner } from "../records/types";
import {
  cipherAssetByteOwner,
  internalAssetByteOwner,
  MissingRecordAssetBytes,
  missingAssetBytes,
  recordAssetByteOwner,
} from "./asset-identity";
import { ownByteStream } from "./owned-byte-stream";

/** Transport-only local cache. No method resolves input.transport or performs object I/O. */
export const createRawRecordAssetStore = (
  input: SpaceAssetsInput,
  references: RecordsAssetReferences,
  lifetime?: AbortSignal,
) => {
  const bytes = createAssetBytesStorage(input.storageRoot, historicalExtensionId);
  const combined = (request?: AbortSignal) => {
    const signals = [input.owner.signal, lifetime, request].filter((signal): signal is AbortSignal => !!signal);
    return signals.length ? AbortSignal.any(signals) : undefined;
  };
  const domainStore = (domain: AssetByteDomain) => {
    const owner = domain === "cipher" ? cipherAssetByteOwner(input.owner) : recordAssetByteOwner(input.owner);
    const internal = internalAssetByteOwner(input.owner, domain);
    const verify = async (asset: Asset, signal?: AbortSignal) => {
      await input.space();
      const active = combined(signal);
      active?.throwIfAborted();
      const expected = assetReferenceSchema.parse(asset);
      try {
        await bytes.verify(owner, expected, active);
      } catch (error) {
        if (missingAssetBytes(error)) throw new MissingRecordAssetBytes(error);
        throw error;
      }
    };
    const read = async (asset: Asset, signal?: AbortSignal) => {
      const handle = await input.space();
      const active = combined(signal);
      active?.throwIfAborted();
      const source = await bytes.open(owner, assetReferenceSchema.parse(asset), active);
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
    const receiveBytes = async (
      id: string,
      expected: Asset,
      source: Parameters<AssetStore["receive"]>[1],
      active: AbortSignal,
    ) => {
      const offset = await bytes.progress(internal, id);
      if (offset > expected.byteLength) throw new Error("Asset integrity mismatch");
      const stream = await openAssetTransferSource(source, offset, active);
      if (stream.locked) throw new Error("Asset download source is already locked");
      let received = offset;
      const bounded = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > expected.byteLength) throw new Error("Asset integrity mismatch");
          controller.enqueue(chunk);
        },
      });
      const piping = stream.pipeTo(bounded.writable, { signal: active });
      void piping.catch(() => {});
      try {
        await bytes.append(internal, id, offset, bounded.readable, active);
        await piping;
        await bytes.publishFrom(internal, id, owner, expected, active);
        active.throwIfAborted();
        await references.finishTransfer(input.owner.ownerId, id, expected, domain);
      } catch (error) {
        if (!bounded.readable.locked) await bounded.readable.cancel(error).catch(() => {});
        await piping.catch(() => {});
        throw error;
      }
    };
    const receive = (asset: Asset, source: Parameters<AssetStore["receive"]>[1], request?: AbortSignal) => {
      const expected = assetReferenceSchema.parse(asset);
      const id = requestHash([domain, expected]);
      return input.operations.run(
        internal,
        id,
        (active) =>
          input.serial(`raw-asset:${domain}:${id}`, async () => {
            await input.space();
            active.throwIfAborted();
            await references.beginTransfer(input.owner.ownerId, id, expected, domain);
            let present = true;
            try {
              await bytes.verify(owner, expected, active);
            } catch (error) {
              if (!missingAssetBytes(error)) throw error;
              present = false;
            }
            if (present) {
              active.throwIfAborted();
              await references.finishTransfer(input.owner.ownerId, id, expected, domain);
              await bytes.removeTransfer(internal, id);
              return;
            }
            await receiveBytes(id, expected, source, active);
          }),
        combined(request),
      );
    };
    return {
      read,
      receive,
      async verifyComplete(assets: Asset[], signal?: AbortSignal) {
        for (const asset of assets) await verify(asset, signal);
      },
    };
  };
  return { ...domainStore("original"), cipher: domainStore("cipher") };
};

export type RawRecordAssetStore = ReturnType<typeof createRawRecordAssetStore>;
type CleanupInput = { storageRoot: string; owner: RecordsOwner; signal?: AbortSignal };

/** Manager-only, after provider/operation/stream drain. Never selects an original version. */
export const removeRecordCipherCache = async (input: CleanupInput & { assets: Asset[] }) => {
  assertOwner(input.owner.ownerId);
  const bytes = createAssetBytesStorage(input.storageRoot, historicalExtensionId);
  for (const asset of input.assets.map((value) => assetReferenceSchema.parse(value))) {
    input.signal?.throwIfAborted();
    try {
      await bytes.removeVersion(cipherAssetByteOwner(input.owner), asset, input.signal);
    } catch (error) {
      if (!missingAssetBytes(error)) throw error;
    }
  }
};

/** Manager-only, after drain; exact typed internal addresses cannot reach public transfer prefixes. */
export const removeRecordRawTransfers = async (
  input: CleanupInput & { transfers: { operationId: string; domain: AssetByteDomain }[] },
) => {
  assertOwner(input.owner.ownerId);
  const bytes = createAssetBytesStorage(input.storageRoot, historicalExtensionId);
  for (const { operationId, domain } of input.transfers) {
    if (!operationId || (domain !== "original" && domain !== "cipher"))
      throw new Error("Invalid raw transfer identity");
    input.signal?.throwIfAborted();
    await bytes.removeTransfer(internalAssetByteOwner(input.owner, domain), operationId);
  }
};
