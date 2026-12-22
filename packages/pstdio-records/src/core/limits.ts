import { ownerOf } from "../store/registry";
import { separateDocumentFields, visibleStates } from "./document-fields";
import { isUnder } from "./paths";
import type { Change, JsonObject, RecordState, Schema } from "./types";

export const storageLimits = { recordBytes: 256 * 1024, commitBytes: 4 * 1024 * 1024 } as const;

export class StorageLimitError extends Error {
  readonly code = "storage_limit_exceeded";
  constructor(readonly data: { limit: "record" | "commit"; recordId?: string; bytes: number; maxBytes: number }) {
    super(`Storage ${data.limit} exceeds ${data.maxBytes} bytes. Store large content in files.`);
  }
}

/** Only structured JSON belongs to the record and commit budgets (RB 7.A.12). */
export const recordBytes = (value: JsonObject) => Buffer.byteLength(JSON.stringify(value));

export const checkLimits = (records: Iterable<RecordState | undefined>) => {
  let total = 0;
  for (const record of records) {
    if (!record || record.vdeleted) continue;
    const bytes = recordBytes(separateDocumentFields(record.val, visibleStates(record)).value);
    if (bytes > storageLimits.recordBytes)
      throw new StorageLimitError({ limit: "record", recordId: record.id, bytes, maxBytes: storageLimits.recordBytes });
    total += bytes;
  }
  if (total > storageLimits.commitBytes)
    throw new StorageLimitError({ limit: "commit", bytes: total, maxBytes: storageLimits.commitBytes });
};

const checkJson = (value: unknown) => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (
    typeof value !== "object" ||
    !value ||
    (!Array.isArray(value) &&
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  ) {
    throw new Error("Record values must be JSON");
  }
  for (const child of Object.values(value)) checkJson(child);
};

const pointer = (path: string) => {
  if (!path.startsWith("/") || /~(?![01])/.test(path)) throw new Error(`Invalid record pointer: ${path}`);
};

const validatePaths = (change: Change, schema: Schema, local: boolean) => {
  for (const path of [...Object.keys(change.set ?? {}), ...(change.unset ?? [])]) {
    pointer(path);
    if (
      local &&
      (schema[change.kind]?.text ?? []).some((text) => path === text || isUnder(path, text) || isUnder(text, path))
    ) {
      throw new Error(`Declared text field requires a text update: ${path}`);
    }
  }
  for (const path of Object.keys(change.text ?? {})) {
    pointer(path);
    if (local && !schema[change.kind]?.text?.includes(path)) throw new Error(`Undeclared text field: ${path}`);
  }
};

export const validateChanges = (changes: Change[], schema: Schema, local = true) => {
  for (const change of changes) {
    ownerOf(change.kind);
    if (!change.id) throw new Error("Record id is required");
    if (change.del && (change.set || change.unset?.length || change.text))
      throw new Error("Delete cannot contain field edits");
    validatePaths(change, schema, local);
    checkJson(change.set ?? {});
  }
};
