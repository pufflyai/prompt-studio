import { createHash } from "node:crypto";
import type { RecordsAssetReferences, ScopedAssetDescriptor } from "pstdio-records-sync";
import { withObjectSlot } from "pstdio-records-sync";
import { openBlob, type SyncSpace, sealBlob, UnreadableSyncData } from "pstdio-sync/encryption";
import type { DocumentRelay } from "pstdio-sync/relay";
import type { Asset } from "pstdio-sync-contracts";
import { MissingRecordAssetBytes } from "./asset-identity";
import type { RawRecordAssetStore } from "./raw-assets";

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const source = (bytes: Uint8Array, offset: number) => new Blob([new Uint8Array(bytes.subarray(offset))]).stream();

export const createAssetRelayTransfers = (input: {
  space: SyncSpace;
  origin: string;
  references: RecordsAssetReferences;
  local: (ownerId: string, signal: AbortSignal) => RawRecordAssetStore;
  relay: (signal: AbortSignal) => Promise<DocumentRelay>;
}) => {
  const storage = (ownerId: string, signal: AbortSignal, cipher = false) => {
    const raw = input.local(ownerId, signal);
    return cipher ? raw.cipher : raw;
  };
  const present = async (ownerId: string, asset: Asset, signal: AbortSignal, cipher = false) => {
    try {
      await storage(ownerId, signal, cipher).verifyComplete([asset]);
      return true;
    } catch (error) {
      if (error instanceof MissingRecordAssetBytes) return false;
      throw error;
    }
  };
  const read = async (ownerId: string, asset: Asset, signal: AbortSignal, cipher = false) =>
    new Uint8Array(await new Response(await storage(ownerId, signal, cipher).read(asset)).arrayBuffer());
  const save = async (ownerId: string, asset: Asset, bytes: Uint8Array, signal: AbortSignal, cipher = false) => {
    await storage(ownerId, signal, cipher).receive(asset, async (offset) => source(bytes, offset));
  };
  const download = async (reference: ScopedAssetDescriptor, signal: AbortSignal) => {
    const { ownerId, asset, encrypted, blobId } = reference;
    if (await present(ownerId, asset, signal)) return;
    if (!(await present(ownerId, encrypted, signal, true))) {
      const relay = await input.relay(signal);
      await withObjectSlot(input.origin, signal, async () => {
        await input.local(ownerId, signal).cipher.receive(encrypted, async (offset) => {
          if (relay.blobs!.read) return relay.blobs!.read(blobId, offset);
          const bytes = await relay.blobs!.get(blobId);
          if (bytes.byteLength !== encrypted.byteLength || digest(bytes) !== encrypted.sha256)
            throw new UnreadableSyncData();
          return source(bytes, offset);
        });
      });
    }
    const plain = await openBlob(input.space, blobId, await read(ownerId, encrypted, signal, true));
    if (plain.byteLength !== asset.byteLength || digest(plain) !== asset.sha256) throw new UnreadableSyncData();
    signal.throwIfAborted();
    await save(ownerId, asset, plain, signal);
  };
  const local = async (ownerId: string, asset: Asset, signal: AbortSignal) => {
    if (await present(ownerId, asset, signal)) return;
    const reference = await input.references.get(ownerId, asset);
    if (!reference) throw new Error("Record asset reference is missing");
    await download(reference, signal);
  };
  const encrypt = async (
    ownerId: string,
    asset: Asset,
    previous: ScopedAssetDescriptor | undefined,
    signal: AbortSignal,
  ) => {
    await local(ownerId, asset, signal);
    const sealed = await sealBlob(input.space, await read(ownerId, asset, signal));
    const encrypted = {
      sha256: digest(sealed.bytes),
      byteLength: sealed.bytes.byteLength,
      mediaType: "application/octet-stream",
    };
    await save(ownerId, encrypted, sealed.bytes, signal, true);
    signal.throwIfAborted();
    const reference = { ownerId, asset, blobId: sealed.blobId, encrypted };
    if (await input.references.set(reference, previous?.blobId ?? null)) return reference;
    const current = await input.references.get(ownerId, asset);
    if (!current) throw new Error("Asset mapping changed during preparation");
    return current;
  };
  return {
    download,
    local,
    async prepare(ownerId: string, asset: Asset, mode: "reuse" | "resume" | "resend", signal: AbortSignal) {
      const previous = await input.references.get(ownerId, asset);
      if (
        previous &&
        (mode === "reuse" || (mode === "resume" && (await input.references.held([previous])).has(previous.blobId)))
      )
        return previous;
      const reference =
        previous && (await present(ownerId, previous.encrypted, signal, true))
          ? previous
          : await encrypt(ownerId, asset, previous, signal);
      const bytes = await read(ownerId, reference.encrypted, signal, true);
      const relay = await input.relay(signal);
      await withObjectSlot(input.origin, signal, () => relay.blobs!.put(reference.blobId, bytes));
      signal.throwIfAborted();
      await input.references.hold([reference]);
      return reference;
    },
  };
};
