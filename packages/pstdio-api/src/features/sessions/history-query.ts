import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { CheckpointCursor } from "./checkpoint-page";

const historyDate = z.iso.datetime().refine((value) => !/\.\d{4}/.test(value), {
  message: "History date filters support at most three fractional second digits.",
});

export const historyQuery = z.strictObject({
  selection: z.strictObject({ sessionIds: z.array(z.string().min(1).max(200)).min(1).max(50) }),
  query: z.string().max(1000).optional(),
  createdFrom: historyDate.optional(),
  createdTo: historyDate.optional(),
  outcome: z.enum(["completed", "failed", "cancelled"]).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  maxBytes: z.number().int().min(1).max(65536).default(65536),
  cursor: z.string().max(16384).optional(),
});
export interface HistoryCursor {
  queryHash: string;
  selectionIndex: number;
  selectionCursor?: string;
  checkpoint?: CheckpointCursor;
  fingerprint?: string;
  foundMessage?: boolean;
}
const parserState = z.strictObject({
  offset: z.number().int().nonnegative(),
  started: z.boolean(),
  depth: z.number().int().min(0).max(10000),
  string: z.boolean(),
  escaped: z.boolean(),
  skipping: z.boolean(),
  separator: z.enum(["start", "value", "separator"]),
  closed: z.boolean(),
});
const cursorSchema = z.strictObject({
  queryHash: z.string(),
  selectionIndex: z.number().int().nonnegative(),
  selectionCursor: z.string().optional(),
  checkpoint: parserState.optional(),
  fingerprint: z.string().optional(),
  foundMessage: z.boolean().optional(),
});
// A restarted host rejects old cursors; it never trusts caller-chosen offsets into nested/tool content.
const cursorSecret = randomBytes(32);
export const historyFingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function encodeHistoryCursor(cursor: HistoryCursor) {
  const data = Buffer.from(JSON.stringify(cursor)).toString("base64url");
  return `${data}.${createHmac("sha256", cursorSecret).update(data).digest("base64url")}`;
}
export function decodeHistoryCursor(token: string | undefined, queryHash: string): HistoryCursor {
  if (!token) return { queryHash, selectionIndex: 0 };
  try {
    const [data, signature, extra] = token.split(".");
    if (!data || !signature || extra !== undefined) throw new Error();
    const expected = createHmac("sha256", cursorSecret).update(data).digest();
    const observed = Buffer.from(signature, "base64url");
    if (expected.length !== observed.length || !timingSafeEqual(expected, observed)) throw new Error();
    const cursor = cursorSchema.parse(JSON.parse(Buffer.from(data, "base64url").toString()));
    if (cursor.queryHash !== queryHash) throw new Error();
    return cursor;
  } catch {
    throw new Error("stale_history_cursor");
  }
}
