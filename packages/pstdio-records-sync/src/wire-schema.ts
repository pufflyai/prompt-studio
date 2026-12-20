import { syncIdSchema } from "pstdio-sync-contracts";
import { z } from "zod";

const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const change = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  set: z.record(z.string(), z.json()).optional(),
  unset: z.array(z.string()).optional(),
  del: z.literal(true).optional(),
  text: z.record(z.string(), z.string()).optional(),
  pbase: z.record(z.string(), counter).optional(),
});
const save = z.object({
  id: z.string().min(1),
  device: z.string().min(1),
  base: counter,
  conditional: z.boolean().optional(),
  legacyCreate: z.literal(true).optional(),
  changes: z.array(change),
  at: z.number(),
  actor: z.string().optional(),
  supersedes: z.array(z.string()).optional(),
});
/** Root assets are streamed separately; these schemas retain the existing core contracts. */
export const batchCoreSchema = z.strictObject({
  device: z.string().min(1),
  counter: counter.min(1),
  saves: z.array(save).max(4096),
});
export const blobPointerSchema = z.strictObject({ blobId: syncIdSchema });
export const pageRecordsSchema = z.array(
  z.object({
    id: z.string().min(1),
    kind: z.string().min(1),
    val: z.record(z.string(), z.json()),
    stamps: z.record(z.string(), z.tuple([counter, z.string()])),
    texts: z.record(z.string(), z.string()).optional(),
    rev: counter,
    deleted: z.boolean(),
  }),
);
export const pageCoreSchema = z.strictObject({ format: z.literal(2), records: pageRecordsSchema });
