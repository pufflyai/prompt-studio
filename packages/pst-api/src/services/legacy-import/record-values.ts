import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordOwner, LegacyRecordRow } from "pstdio-db";
import {
  type Change,
  checkLimits,
  emptyRecord,
  flatten,
  type Json,
  type JsonObject,
  joinPath,
  mergeText,
  type RecordState,
  type Save,
  valueAt,
  visible,
} from "pstdio-records";
import { type OrderedOperation, orderedBody } from "pstdio-sync/records";
import { kindName, recordId } from "../records/identity";

export type RecordOwner = LegacyRecordOwner & { installed: boolean };
const object = (value: Json): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const parseAddress = (id: string) => {
  try {
    const parts = JSON.parse(id);
    if (Array.isArray(parts) && parts.every((p) => typeof p === "string")) return parts as string[];
  } catch {
    // Opaque record IDs predate namespaced storage.
  }
  return [];
};
const address = (owner: RecordOwner, id: string) => {
  const ext = canonicalExtensionId(owner.extensionId);
  const [scope, project, type, name, key] = parseAddress(id);
  let kind = "legacy";
  if (owner.installed && scope === "project" && project === owner.projectId) {
    if (type === "collection" && key && name) kind = name;
    if (type === "kv") kind = "setting";
  }
  return { id: recordId(ext, id), kind: kindName(ext, kind) };
};

const stamp = (record: RecordState) => {
  const paths = record.deleted ? ["#del"] : Object.keys(flatten(record.val));
  for (const path of paths.length ? paths : ["#exists"]) record.stamps[path] = [0, "legacy"];
  return record;
};

const confirmed = (row: LegacyRecordRow, id: string, kind: string) => {
  if (!row.canonical) return;
  const record = emptyRecord(id, kind);
  if (row.canonical.deleted) {
    record.deleted = record.vdeleted = true;
    return stamp(record);
  }
  const body = orderedBody(row.canonical);
  if (body.asset || body.shared || Object.keys(body.nativeSources).length)
    throw new Error("Unsupported legacy canonical channel");
  record.val = object(body.value) ? body.value : { value: body.value };
  for (const [key, graph] of Object.entries(row.canonical.texts ?? {})) {
    if (!key.startsWith("/value/") || graph.pending.length) throw new Error("Unresolved legacy text history");
    const path = key.slice("/value".length);
    if (mergeText([graph.state]).text !== valueAt(record.val, path)) throw new Error("Legacy text mismatch");
    record.texts![path] = graph.state;
  }
  checkLimits([record]);
  return stamp(record);
};

const applyFields = (change: Change, edit: OrderedOperation["edits"][number]) => {
  for (const field of edit.changes) {
    const [channel, ...keys] = field.path;
    if (channel !== "value") {
      if ("set" in field && field.set === null && (channel === "asset" || channel === "shared")) continue;
      throw new Error("Unsupported pending record channel");
    }
    if (!keys.length) {
      if (!("set" in field)) throw new Error("Cannot unset a legacy record root");
      change.set = flatten(object(field.set) ? field.set : { value: field.set });
    } else if ("remove" in field) {
      change.unset ??= [];
      change.unset.push(joinPath(...keys));
    } else {
      change.set ??= {};
      change.set[joinPath(...keys)] = field.set;
    }
  }
};
const pendingChange = (owner: RecordOwner, edit: OrderedOperation["edits"][number]) => {
  const change: Change = address(owner, edit.recordId);
  if (edit.deleted) return { ...change, del: true as const };
  applyFields(change, edit);
  for (const text of edit.texts ?? []) {
    const [channel, ...keys] = text.path;
    if (channel !== "value" || !keys.length) throw new Error("Invalid legacy text address");
    change.text ??= {};
    change.text[joinPath(...keys)] = text.update;
  }
  return change;
};

export const pendingOperation = (owner: RecordOwner, operation: OrderedOperation, device: string) =>
  ({
    id: operation.operationId,
    device,
    base: 0,
    at: 0,
    ...(operation.edits.some((edit) => edit.condition) && { conditional: true }),
    changes: operation.edits.map((edit) => pendingChange(owner, edit)),
  }) satisfies Save;

// Convert deltas into self-contained drafts before writing pending pages. A
// refused earlier operation can no longer strand its successor's insertions.
const completeTexts = (id: string, canonical: RecordState | undefined, pending: Save[]) => {
  const states = { ...canonical?.texts };
  for (const save of pending) {
    const change = save.changes.find((change) => change.id === id);
    if (!change?.text) continue;
    for (const [path, update] of Object.entries(change.text)) {
      states[path] = mergeText([states[path], update]).state;
      change.text[path] = states[path]!;
    }
  }
};

export const importRecord = (owner: RecordOwner, row: LegacyRecordRow, queue: Map<string, Save[]>, joined: boolean) => {
  const { id, kind } = address(owner, row.recordId);
  const base = confirmed(row, id, kind);
  const pending = queue.get(id) ?? [];
  queue.delete(id);
  completeTexts(id, base, pending);
  const record = visible(id, kind, base, pending);
  const expected = object(row.value) ? row.value : { value: row.value };
  if (!record || row.deleted !== record.vdeleted || (!row.deleted && !isDeepStrictEqual(record.val, expected)))
    throw new Error("Legacy visible record verification failed");
  checkLimits([record]);
  if (joined || !pending.length) return record;
  const settled = emptyRecord(id, kind);
  settled.deleted = settled.vdeleted = record.vdeleted;
  if (!record.vdeleted) {
    settled.val = record.val;
    settled.texts = record.optimisticTexts ?? record.texts;
  }
  return stamp(settled);
};
