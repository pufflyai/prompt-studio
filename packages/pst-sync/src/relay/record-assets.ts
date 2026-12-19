import type { Asset, AssetReference } from "pstdio-sync-contracts";
import { openBlob, type SyncSpace, sealBlob, UnreadableSyncData } from "../encryption";
import type { AssetStore } from "../shared";
import { DocumentBlobsMissing, type DocumentRelay } from "./document-sync-types";
import type { FileProgress, SyncFileTransfer } from "./transfer-progress";

/** Local memory of which relay blob holds each asset's ciphertext, so retries reuse the same bytes. */
export interface AssetReferences {
  get(sha256: string): Promise<AssetReference | undefined>;
  set(reference: AssetReference): Promise<void>;
  getMany?(hashes: string[]): Promise<Map<string, AssetReference>>;
  setMany?(references: AssetReference[]): Promise<void>;
  /**
   * Blob IDs of these references that the relay confirmed it holds. A reference is saved before its
   * upload, so only this confirmation lets a resumed upload skip a file without asking the relay.
   */
  held?(references: AssetReference[]): Promise<Set<string>>;
  /** Records that the relay holds these references' blobs. */
  hold?(references: AssetReference[]): Promise<void>;
  /** Forgets blobs the relay reported missing, including references to them, so their files upload again. */
  release?(blobIds: string[]): Promise<void>;
}

/**
 * How an upload treats a file that already has a reference:
 * - `reuse`: a compaction lists files earlier updates uploaded, so a reference is enough.
 * - `resume`: skip files the relay confirmed; upload the rest. Founding and new saves use this.
 * - `resend`: the relay lost the stream, so every file is sent again.
 */
export type AssetUploadMode = "reuse" | "resume" | "resend";

const referenceBatchSize = 64;

const sha256 = async (bytes: Uint8Array) => {
  const hash = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** Moves the files that synced records point to. A record never arrives before its file (R21). */
export const createRecordAssets = (input: {
  space: SyncSpace;
  assets?: AssetStore;
  blobs?: DocumentRelay["blobs"];
  references: AssetReferences;
  progress?: FileProgress;
}) => {
  const require = () => {
    if (!input.assets || !input.blobs) throw new Error("Record asset transport is unavailable");
    return { assets: input.assets, blobs: input.blobs };
  };
  const read = async (asset: Asset) =>
    new Uint8Array(await new Response(await require().assets.read(asset)).arrayBuffer());
  const save = (asset: Asset, bytes: Uint8Array) =>
    require().assets.receive(asset, async (offset) =>
      new Blob([bytes.subarray(offset) as Uint8Array<ArrayBuffer>]).stream(),
    );
  const complete = async (asset: Asset) => {
    try {
      await require().assets.verifyComplete([asset]);
      return true;
    } catch {
      return false;
    }
  };
  const encrypt = async (asset: Asset) => {
    const sealed = await sealBlob(input.space, await read(asset));
    const encrypted = {
      sha256: await sha256(sealed.bytes),
      byteLength: sealed.bytes.length,
      mediaType: "application/octet-stream",
    };
    // Keep the ciphertext before its random relay ID is remembered, so a retry uploads the same bytes.
    await save(encrypted, sealed.bytes);
    const reference = { asset, blobId: sealed.blobId, encrypted };
    await input.references.set(reference);
    return reference;
  };
  const receiveCiphertext = async (reference: AssetReference, transfer: SyncFileTransfer) => {
    if (await complete(reference.encrypted)) return;
    {
      const { assets, blobs } = require();
      // A ranged read lets an interrupted download continue from the bytes already stored. The
      // asset store checks those bytes itself and rejects a mismatch as unreadable.
      const read = blobs.read;
      if (read)
        await assets.receive(reference.encrypted, async (offset) => {
          transfer.completedBytes = offset;
          const body = await read(reference.blobId, offset);
          return body.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
              transform(bytes, controller) {
                transfer.completedBytes += bytes.byteLength;
                input.progress?.({ ...transfer });
                controller.enqueue(bytes);
              },
            }),
          );
        });
      else {
        const bytes = await blobs.get(reference.blobId);
        if ((await sha256(bytes)) !== reference.encrypted.sha256) throw new UnreadableSyncData();
        await save(reference.encrypted, bytes);
      }
    }
  };
  const uploadReference = async (asset: Asset, reference: AssetReference, name: string | undefined) => {
    const transfer: SyncFileTransfer = {
      id: asset.sha256,
      name,
      direction: "upload",
      status: "active",
      byteLength: asset.byteLength,
      completedBytes: 0,
      totalBytes: reference.encrypted.byteLength,
    };
    input.progress?.({ ...transfer, status: "queued" });
    input.progress?.(transfer);
    try {
      await require().blobs.put(reference.blobId, await read(reference.encrypted), (completedBytes) => {
        transfer.completedBytes = completedBytes;
        input.progress?.({ ...transfer });
      });
      input.progress?.({ ...transfer, status: "completed", completedBytes: transfer.totalBytes });
    } catch (error) {
      input.progress?.({ ...transfer, status: "failed" });
      throw error;
    }
  };
  const savedReferences = async (hashes: string[]) => {
    if (input.references.getMany) return input.references.getMany(hashes);
    const saved = new Map<string, AssetReference>();
    for (const hash of hashes) {
      const reference = await input.references.get(hash);
      if (reference) saved.set(hash, reference);
    }
    return saved;
  };
  const uploadBatch = async (batch: Asset[], mode: AssetUploadMode, names: Map<string, string>) => {
    const known = await savedReferences(batch.map((asset) => asset.sha256));
    const held = mode === "resume" ? await input.references.held?.([...known.values()]) : undefined;
    const references: AssetReference[] = [];
    const sent: AssetReference[] = [];
    // Keep finished uploads even when a later file fails, so the retry continues after them.
    const confirm = async () => {
      if (sent.length) await input.references.hold?.(sent);
    };
    try {
      for (const asset of batch) {
        const previous = known.get(asset.sha256);
        if (previous && (mode === "reuse" || held?.has(previous.blobId))) {
          references.push(previous);
          continue;
        }
        // A missing local ciphertext copy cannot be resent as the same blob, so it gets a new one.
        const reference = previous && (await complete(previous.encrypted)) ? previous : await encrypt(asset);
        await uploadReference(asset, reference, names.get(asset.sha256));
        sent.push(reference);
        references.push(reference);
      }
    } catch (error) {
      await confirm().catch(() => undefined);
      throw error;
    }
    await confirm();
    return references;
  };
  /**
   * A file this device already holds keeps the relay's copy. Without its reference, the next upload
   * would encrypt the file under a new blob ID and orphan the one the relay holds.
   */
  const adoptPresent = async (present: AssetReference[], holding: AssetReference[]) => {
    if (!present.length && !holding.length) return;
    const saved = await savedReferences(present.map((reference) => reference.asset.sha256));
    const held = await input.references.held?.([...saved.values()]);
    // A saved reference the relay never confirmed, for example a failed upload synced from another
    // device, gives way to the frame's copy, which the relay holds.
    const adopted = present.filter((reference) => {
      const stored = saved.get(reference.asset.sha256);
      return !stored || (stored.blobId !== reference.blobId && !!held && !held.has(stored.blobId));
    });
    if (adopted.length && input.references.setMany) await input.references.setMany(adopted);
    else for (const reference of adopted) await input.references.set(reference);
    // Every frame reference came from the relay, so the blob it names is there.
    const current = present.filter((reference) => saved.get(reference.asset.sha256)?.blobId === reference.blobId);
    const confirmed = [...new Set([...holding, ...adopted, ...current])];
    if (confirmed.length) await input.references.hold?.(confirmed);
  };
  return {
    /** Uploads each asset's ciphertext as `mode` allows and returns where other devices find it. */
    async upload(assets: Asset[], mode: AssetUploadMode, names = new Map<string, string>()) {
      const references: AssetReference[] = [];
      const unique = [...new Map(assets.map((asset) => [asset.sha256, asset])).values()];
      for (let offset = 0; offset < unique.length; offset += referenceBatchSize)
        references.push(...(await uploadBatch(unique.slice(offset, offset + referenceBatchSize), mode, names)));
      return references;
    },
    /** Rethrows `error`. Blobs the relay reported missing are forgotten first, so the next pass sends them again. */
    missing: async (error: unknown) => {
      if (error instanceof DocumentBlobsMissing && error.blobIds.length)
        await input.references.release?.(error.blobIds);
      throw error;
    },
    /**
     * Downloads and decrypts every referenced asset this device does not have yet. Bytes that do not
     * decrypt or do not match their reference throw `UnreadableSyncData`.
     */
    async download(references: AssetReference[], names = new Map<string, string>()) {
      const pending = [];
      const present: AssetReference[] = [];
      for (const reference of references) {
        if (await complete(reference.asset)) {
          present.push(reference);
          continue;
        }
        const transfer: SyncFileTransfer = {
          id: reference.asset.sha256,
          name: names.get(reference.asset.sha256),
          direction: "download",
          status: "queued",
          byteLength: reference.asset.byteLength,
          completedBytes: 0,
          totalBytes: reference.encrypted.byteLength,
        };
        input.progress?.(transfer);
        pending.push({ reference, transfer });
      }
      const received: typeof pending = [];
      const holding: AssetReference[] = [];
      const batchSize = input.references.setMany ? referenceBatchSize : 1;
      const publish = async () => {
        if (!received.length) return;
        const batch = received.splice(0);
        try {
          if (input.references.setMany) await input.references.setMany(batch.map(({ reference }) => reference));
          else await input.references.set(batch[0]!.reference);
        } catch (error) {
          for (const { transfer } of batch) input.progress?.({ ...transfer, status: "failed" });
          throw error;
        }
        for (const { transfer } of batch)
          input.progress?.({ ...transfer, status: "completed", completedBytes: transfer.totalBytes });
      };
      try {
        for (const { reference, transfer } of pending) {
          transfer.status = "active";
          input.progress?.({ ...transfer });
          try {
            await receiveCiphertext(reference, transfer);
            const plain = await openBlob(input.space, reference.blobId, await read(reference.encrypted));
            if ((await sha256(plain)) !== reference.asset.sha256) throw new UnreadableSyncData();
            await save(reference.asset, plain);
            received.push({ reference, transfer });
            holding.push(reference);
          } catch (error) {
            input.progress?.({ ...transfer, status: "failed" });
            throw error;
          }
          if (received.length === batchSize) await publish();
        }
      } finally {
        await publish();
      }
      await adoptPresent(present, holding);
    },
  };
};
