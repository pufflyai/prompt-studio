import { gunzipSync, gzipSync } from "node:zlib";
import type { PageRecord, Save } from "pstdio-records";
import { z } from "zod";
import { collectBatchAssetUses, collectPageAssetUses } from "./asset-wire";
import { decodeBudget, RecordsDecodeBudgetError } from "./decoder/budget";
import { InvalidRecordsPayloadError, validatePayload } from "./decoder/errors";
import { decodeOwnedCore } from "./decoder/stream";
import { batchCoreSchema, blobPointerSchema, pageCoreSchema, pageRecordsSchema } from "./wire-schema";

const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const manifestSchema = z.strictObject({
  format: z.literal(2),
  epoch: counter,
  upToSeq: counter,
  upToPos: counter,
  devices: z.record(z.string(), counter),
  pages: z.record(
    z.string().regex(/^(?:[0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])$/),
    z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  ),
});
export const summarySchema = manifestSchema.omit({ pages: true, upToPos: true });
export type Manifest = z.infer<typeof manifestSchema>;

// Reject an unreadable local frame before publishing its compressed bytes or advancing the head.
export const encode = (value: unknown, maxBytes = decodeBudget("frame")) => {
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > maxBytes) throw new RecordsDecodeBudgetError(maxBytes);
  return gzipSync(Buffer.from(text), { level: 1 });
};
export const decode = (bytes: Uint8Array, maxBytes = decodeBudget("control")) => {
  try {
    return JSON.parse(gunzipSync(bytes, { maxOutputLength: maxBytes }).toString("utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ERR_BUFFER_TOO_LARGE") throw new RecordsDecodeBudgetError(maxBytes);
    throw error;
  }
};
const batchFrom = async (frame: Awaited<ReturnType<typeof decodeOwnedCore>>, seq: number, signal: AbortSignal) => {
  const value = validatePayload(() => batchCoreSchema.parse(frame.value));
  validatePayload(() => {
    if (value.saves.some((save) => save.device !== value.device)) throw new Error("Invalid batch author");
  });
  const saves = value.saves as Save[];
  const uses = await collectBatchAssetUses(saves, signal);
  const assets = await frame.assets(uses);
  signal.throwIfAborted();
  return { ...value, saves, seq, assets };
};

/** Consumes privately owned decrypted gzip bytes; callers retain immutable ownership while pending. */
export const decodeUpdatePayload = async (bytes: Uint8Array, seq: number, request?: AbortSignal) => {
  const signal = request ?? new AbortController().signal;
  signal.throwIfAborted();
  const frame = await decodeOwnedCore(bytes, "update", signal);
  if (frame.value && typeof frame.value === "object" && "blobId" in frame.value) {
    const pointer = validatePayload(() => {
      if (frame.hasAssets) throw new Error("A blob pointer must be the entire frame");
      return blobPointerSchema.parse(frame.value);
    });
    signal.throwIfAborted();
    return { type: "blob", ...pointer } as const;
  }
  const batch = await batchFrom(frame, seq, signal);
  signal.throwIfAborted();
  return { type: "batch", batch } as const;
};
export const decodeBatch = async (bytes: Uint8Array, seq: number, signal?: AbortSignal) => {
  const result = await decodeUpdatePayload(bytes, seq, signal);
  signal?.throwIfAborted();
  if (result.type !== "batch") throw new InvalidRecordsPayloadError(new Error("Expected a records batch"));
  return result.batch;
};
export const decodePagePayload = async (bytes: Uint8Array, request?: AbortSignal) => {
  const signal = request ?? new AbortController().signal;
  signal.throwIfAborted();
  const frame = await decodeOwnedCore(bytes, "page", signal);
  const records = validatePayload(() => {
    if (Array.isArray(frame.value)) return pageRecordsSchema.parse(frame.value) as PageRecord[];
    if (!frame.hasAssets) throw new Error("A format-2 page requires assets");
    return pageCoreSchema.parse(frame.value).records as PageRecord[];
  });
  const uses = await collectPageAssetUses(records, signal);
  const assets = await frame.assets(uses);
  signal.throwIfAborted();
  return { records, assets };
};
