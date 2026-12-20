import { canonicalOf } from "../core/identity";
import { storageLimits } from "../core/limits";
import { applyVisible } from "../core/merge";
import { diff, flatten, valueAt } from "../core/paths";
import { mergeText, textEdit } from "../core/text";
import type { Change, Json, JsonObject, RecordState, Save, Schema } from "../core/types";
import type { PendingEntry } from "../store/types";

export { canonicalOf };

export type SaveState = "saved-locally" | "waiting" | "synced" | "refused";
export interface SaveOutcome {
  status: "synced" | "refused";
  dropped?: { id: string; path: string }[];
  conflicts?: { id: string; path: string }[];
  /** Stable refusal code from engine validation or the space's canonical policy. */
  code?: string;
}
export interface ChangeEvent {
  ids: string[];
  kinds: string[];
  origin: "local" | "remote" | "reset";
  seq: number;
}
export interface Orderer {
  readonly immediate?: boolean;
  push(counter: number, saves: Save[]): void;
}
export class LocalOrderer implements Orderer {
  readonly immediate = true;
  push() {}
}

export const syncState = (orderer: Orderer | null, online: boolean, pending: number) => {
  if (!orderer || orderer.immediate) return "local";
  if (!online) return "offline";
  return pending ? "waiting" : "synced";
};
export type PageRecord = Pick<RecordState, "id" | "kind" | "stamps" | "texts" | "rev" | "deleted"> & {
  val: JsonObject;
};

export const pendingIndex = (saves: Save[]) => {
  const index = new Map<string, Save[]>();
  for (const save of saves) {
    for (const id of new Set(save.changes.map((change) => change.id))) {
      const list = index.get(id) ?? [];
      list.push(save);
      index.set(id, list);
    }
  }
  return index;
};

export const visible = (id: string, kind: string, canon: RecordState | undefined, pending?: Save[]) => {
  if (!pending?.length) return canon ? { ...canon, canon: null, vdeleted: canon.deleted } : undefined;
  if (canon?.deleted) return { ...canon, canon: null, vdeleted: true };
  let val: JsonObject = canon?.val ?? {};
  let exists = !!canon;
  let deleted = false;
  const texts = { ...(canon?.texts ?? {}) };
  const changes = pending.flatMap((save) =>
    canon && save.legacyCreate ? [] : save.changes.filter((change) => change.id === id && change.kind === kind),
  );
  for (const change of changes) {
    if (change.del) {
      deleted = true;
      exists = false;
    } else if (!deleted) {
      val = applyVisible(val, change, texts);
      exists = true;
    }
  }
  const record: RecordState = {
    id,
    kind,
    val,
    canon: canon?.val ?? {},
    stamps: canon?.stamps ?? {},
    texts: canon?.texts ?? {},
    ...(Object.keys(texts).length && { optimisticTexts: texts }),
    rev: canon?.rev ?? 0,
    deleted: false,
    vdeleted: deleted || !exists,
  };
  return record;
};

export const withoutNoops = (changes: Change[], records: Map<string, RecordState>) => {
  const out: Change[] = [];
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const change of changes) {
    if (seen.has(change.id)) repeated.add(change.id);
    seen.add(change.id);
  }
  for (const change of changes) {
    const record = records.get(change.id);
    if (
      repeated.has(change.id) ||
      change.del ||
      change.text ||
      change.unset?.length ||
      !record ||
      record.vdeleted ||
      !change.set
    ) {
      out.push(change);
      continue;
    }
    const flat = flatten(record.val);
    const set: Record<string, Json> = {};
    for (const path in change.set)
      if (JSON.stringify(flat[path]) !== JSON.stringify(change.set[path])) set[path] = change.set[path];
    if (Object.keys(set).length) out.push({ ...change, set });
  }
  return out;
};

export const valueChange = (
  id: string,
  kind: string,
  next: JsonObject,
  current: RecordState | undefined,
  schema: Schema,
  textState: (path: string) => string | undefined,
) => {
  const texts = new Set(schema[kind]?.text ?? []);
  const { set, unset } = diff(current && !current.vdeleted ? current.val : {}, next, texts);
  const change: Change = { id, kind };
  if (Object.keys(set).length || !current) change.set = set;
  if (unset.length) change.unset = unset;
  for (const path of texts) {
    const before = current ? valueAt(current.val, path) : undefined;
    const after = valueAt(next, path);
    if (typeof after !== "string" && (before !== undefined || after !== undefined)) {
      throw new Error(`Declared text field ${path} requires a string; clear it with an empty string`);
    }
    if (typeof after === "string" && before !== after) {
      change.text ??= {};
      change.text[path] = textEdit(textState(path), after);
    }
  }
  return change.set || change.unset || change.text ? change : null;
};

export const pendingTextUpdatesOf = (current: RecordState | undefined, pending: Save[], id: string, path: string) =>
  pending.flatMap((save) => {
    if (save.legacyCreate && canonicalOf(current)) return [];
    return save.changes.flatMap((change) =>
      change.id === id && (!current || change.kind === current.kind) && change.text?.[path] ? [change.text[path]] : [],
    );
  });

export const textStateOf = (current: RecordState | undefined, pending: Save[], id: string, path: string) => {
  const updates = pendingTextUpdatesOf(current, pending, id, path);
  if (!current?.texts?.[path] && !updates.length) return undefined;
  return mergeText([current?.texts?.[path], ...updates]).state;
};

export const batchPending = (pending: PendingEntry[], maximum: number) => {
  const chunk: PendingEntry[] = [];
  let bytes = 2;
  for (const entry of pending) {
    if (entry.batch !== null) continue;
    const size = Buffer.byteLength(JSON.stringify(entry.save)) + 1;
    if (chunk.length && (chunk.length >= maximum || bytes + size > storageLimits.commitBytes)) break;
    chunk.push(entry);
    bytes += size;
  }
  return chunk;
};
