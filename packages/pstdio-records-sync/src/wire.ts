import { gunzipSync, gzipSync } from "node:zlib";
import type { OrderedBatch, PageRecord, Save } from "pstdio-records";
import { z } from "zod";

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
  changes: z.array(change),
  at: z.number(),
  actor: z.string().optional(),
  supersedes: z.array(z.string()).optional(),
});
const batch = z.strictObject({ device: z.string().min(1), counter: counter.min(1), saves: z.array(save).max(4096) });
const record = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  val: z.record(z.string(), z.json()),
  stamps: z.record(z.string(), z.tuple([counter, z.string()])),
  texts: z.record(z.string(), z.string()).optional(),
  rev: counter,
  deleted: z.boolean(),
});

export const encode = (value: unknown) => gzipSync(Buffer.from(JSON.stringify(value)), { level: 1 });
export const decode = (bytes: Uint8Array) => JSON.parse(gunzipSync(bytes).toString("utf8")) as unknown;
export const decodeBatch = (bytes: Uint8Array, seq: number) => {
  const value = batch.parse(decode(bytes));
  if (value.saves.some((save) => save.device !== value.device)) throw new Error("Invalid batch author");
  return { ...value, saves: value.saves as Save[], seq } as OrderedBatch;
};
export const decodePage = (bytes: Uint8Array) => z.array(record).parse(decode(bytes)) as PageRecord[];
