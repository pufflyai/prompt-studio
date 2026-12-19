import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import type { AssetReference, ExtensionAssetsApi } from "pstdio-api-contracts/extension-kernel";
import { assetSchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { historyIdentity } from "./identity";

export const transcriptChunkBytes = 1024 * 1024;
export const transcriptSchema = z.strictObject({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  byteLength: z.number().int().nonnegative().safe(),
  chunks: z.array(z.strictObject({ $asset: assetSchema })),
});
export type HistoryTranscript = z.infer<typeof transcriptSchema>;
export interface CapturedHistoryFile {
  path: string;
  byteLength: number;
  sha256: string;
  mediaType?: string;
}

const cancelStages = async (assets: ExtensionAssetsApi, ids: string[]) => {
  const results = await Promise.allSettled(ids.map((id) => assets.cancel(id)));
  const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (failures.length) throw new AggregateError(failures, "History asset cleanup failed");
};

const stageIdentity = async (assets: ExtensionAssetsApi, base: string, signal?: AbortSignal) => {
  // Core retains at most 10,000 terminal receipts; one of these 10,001 distinct candidates must be available.
  for (let attempt = 0; attempt <= 10_000; attempt++) {
    signal?.throwIfAborted();
    const operationId = attempt ? historyIdentity("asset-retry", [base, attempt]) : base;
    const previous = await assets.getTransfer(operationId);
    signal?.throwIfAborted();
    // Keep an interrupted transfer resumable; cancellation is terminal for that attempt only.
    if (previous?.status !== "cancelled") return operationId;
  }
  throw new Error("History asset retries exceed retained cancellation receipts");
};

/** The app capture binds hash/length to its revision; mutable source files are never trusted after capture. */
export const stageTranscript = async (input: {
  file: CapturedHistoryFile;
  assets: ExtensionAssetsApi;
  operationId: string;
  signal?: AbortSignal;
}) => {
  const { file, assets, signal } = input;
  transcriptSchema.pick({ sha256: true, byteLength: true }).parse({ sha256: file.sha256, byteLength: file.byteLength });
  const ids: string[] = [];
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    signal?.throwIfAborted();
    handle = await open(file.path, "r");
    const hash = createHash("sha256");
    const chunks: HistoryTranscript["chunks"] = [];
    let position = 0;
    while (position < file.byteLength) {
      signal?.throwIfAborted();
      const bytes = Buffer.alloc(Math.min(transcriptChunkBytes, file.byteLength - position));
      let filled = 0;
      while (filled < bytes.length) {
        const { bytesRead } = await handle.read(bytes, filled, bytes.length - filled, position + filled);
        if (!bytesRead) throw new Error("History file snapshot changed");
        filled += bytesRead;
      }
      hash.update(bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const base = historyIdentity("asset", [input.operationId, chunks.length, sha256]);
      const operationId = await stageIdentity(assets, base, signal);
      ids.push(operationId);
      const asset = await assets.stage({
        operationId,
        source: new Blob([bytes], { type: file.mediaType ?? "application/octet-stream" }),
      });
      signal?.throwIfAborted();
      if (asset.sha256 !== sha256 || asset.byteLength !== bytes.length)
        throw new Error("History asset does not match captured bytes");
      chunks.push({ $asset: asset });
      position += bytes.length;
    }
    const extra = await handle.read(Buffer.alloc(1), 0, 1, position);
    if (extra.bytesRead || hash.digest("hex") !== file.sha256) throw new Error("History file snapshot changed");
    await assets.verifyComplete(chunks.map((chunk) => chunk.$asset));
    signal?.throwIfAborted();
    return {
      value: { sha256: file.sha256, byteLength: file.byteLength, chunks },
      cancel: () => cancelStages(assets, ids),
    };
  } catch (error) {
    try {
      await cancelStages(assets, ids);
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "History publication and asset cleanup failed");
    }
    throw error;
  } finally {
    await handle?.close();
  }
};

/** Completion verifies both each asset stream and the complete captured transcript. */
export const readTranscript = (value: HistoryTranscript, assets: ExtensionAssetsApi, signal?: AbortSignal) => {
  const transcript = transcriptSchema.parse(value);
  if (
    transcript.chunks.some((chunk) => chunk.$asset.byteLength > transcriptChunkBytes) ||
    transcript.chunks.reduce((size, chunk) => size + chunk.$asset.byteLength, 0) !== transcript.byteLength
  )
    throw new Error("Invalid history transcript chunks");
  const hash = createHash("sha256");
  let index = 0;
  let received = 0;
  let chunkBytes = 0;
  let ended = false;
  let reason: unknown;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const release = async (reason?: unknown) => {
    const current = reader;
    reader = undefined;
    if (current) {
      try {
        await current.cancel(reason);
      } finally {
        current.releaseLock();
      }
    }
  };
  const end = (error?: unknown) => {
    ended = true;
    reason = error;
    signal?.removeEventListener("abort", abort);
    return release(error);
  };
  let streamController: ReadableStreamDefaultController<Uint8Array>;
  const abort = () => {
    if (ended) return;
    streamController.error(signal?.reason);
    void end(signal?.reason).catch(() => {});
  };
  const chunkReader = async (asset: AssetReference) => {
    if (reader) return reader;
    const stream = await assets.read(asset);
    if (ended) {
      await stream.cancel(reason);
      return undefined;
    }
    reader = stream.getReader();
    return reader;
  };
  const nextBytes = async () => {
    while (index < transcript.chunks.length) {
      const asset = transcript.chunks[index].$asset;
      const current = await chunkReader(asset);
      if (!current) return null;
      signal?.throwIfAborted();
      const next = await current.read();
      if (ended) return null;
      signal?.throwIfAborted();
      if (next.done) {
        current.releaseLock();
        reader = undefined;
        if (chunkBytes !== asset.byteLength) throw new Error("Incomplete history transcript chunk");
        chunkBytes = 0;
        index++;
        continue;
      }
      chunkBytes += next.value.byteLength;
      received += next.value.byteLength;
      if (chunkBytes > asset.byteLength) throw new Error("History transcript chunk exceeded its length");
      hash.update(next.value);
      return next.value;
    }
    return null;
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
    },
    async pull(controller) {
      try {
        if (ended) return;
        signal?.throwIfAborted();
        const bytes = await nextBytes();
        if (ended) return;
        if (bytes) {
          controller.enqueue(bytes);
          return;
        }
        if (received !== transcript.byteLength || hash.digest("hex") !== transcript.sha256)
          throw new Error("History transcript hash mismatch");
        await end();
        controller.close();
      } catch (error) {
        if (ended) return;
        await end(error);
        controller.error(error);
      }
    },
    cancel: end,
  });
};
