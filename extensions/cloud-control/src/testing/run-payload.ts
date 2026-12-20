import type { JsonObject } from "@pstdio/sdk/extensions";
import type { RunRecord } from "./runs";

// A checkpoint disappears after handoff. Its file-backed error needs a stable
// text path so it can be cleared independently of the checkpoint metadata.
export function runPayload(record: RunRecord, previous?: JsonObject) {
  const pending = record.pendingResult;
  const { error, ...summary } = pending?.summary ?? {};
  const stored =
    pending && error !== undefined
      ? { ...record, pendingResult: { ...pending, summary }, pendingError: error }
      : { ...record, ...(previous?.pendingError !== undefined ? { pendingError: "" } : {}) };
  return stored as unknown as JsonObject;
}
export function runValue(fields: JsonObject) {
  const { pendingError, ...stored } = fields;
  const run = stored as unknown as RunRecord;
  const pending = run.pendingResult;
  if (!pending || typeof pendingError !== "string") return run;
  return { ...run, pendingResult: { ...pending, summary: { ...pending.summary, error: pendingError } } };
}
