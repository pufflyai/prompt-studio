import { ancestors, clearAt, flatten, isUnder, unflatten } from "./paths";
import { mergeText } from "./text";
import type { Change, Json, JsonObject, Pos, RecordState, Save, Stamps } from "./types";

const DELETE_PATH = "#del";

export function emptyRecord(id: string, kind: string) {
  const record: RecordState = {
    id,
    kind,
    val: {},
    canon: null,
    stamps: {},
    rev: 0,
    deleted: false,
    vdeleted: false,
    texts: {},
  };
  return record;
}

export const canonValue = (r: RecordState) => r.canon ?? r.val;

const markEmptyCreation = (state: RecordState, previous: RecordState | undefined, position: Pos, device: string) => {
  if (previous || Object.keys(state.stamps).length) return;
  // Later own conditional saves must recognize the author even without field stamps.
  state.stamps["#exists"] = [position, device];
};

/** Is `path` (or an ancestor or descendant) changed by another device after `base`? */
function changedSince(stamps: Stamps, path: string, base: Pos, device: string) {
  const hit = (k: string) => {
    const s = stamps[k];
    return s !== undefined && s[0] > base && s[1] !== device;
  };
  if (hit(path)) return true;
  for (const a of ancestors(path)) if (hit(a)) return true;
  for (const k in stamps) if (isUnder(k, path) && hit(k)) return true;
  return false;
}

const baseFor = (change: Change, save: Save, path: string) => change.pbase?.[path] ?? save.base;

/** Paths of `change` that conflict with canonical state. A deleted record conflicts entirely. */
export function conflicts(state: RecordState | undefined, change: Change, save: Save) {
  if (!state) return [];
  if (state.deleted) return [DELETE_PATH];
  const out: string[] = [];
  if (change.del) {
    for (const k in state.stamps) {
      const s = state.stamps[k];
      if (s[0] > save.base && s[1] !== save.device) return [k];
    }
    return out;
  }
  for (const p of change.unset ?? [])
    if (changedSince(state.stamps, p, baseFor(change, save, p), save.device)) out.push(p);
  for (const p in change.set ?? {})
    if (changedSince(state.stamps, p, baseFor(change, save, p), save.device)) out.push(p);
  return out;
}

export interface ApplyResult {
  /** Undefined when a change to a missing record created nothing. */
  state: RecordState | undefined;
  dropped: string[];
  changed: boolean;
}

/**
 * Apply one change of a relay-ordered save to canonical state. Deterministic: every device
 * applying the same ordered stream to the same base gets the same result.
 */
export function applyCanonical(prev: RecordState | undefined, change: Change, save: Save, p: Pos) {
  if (prev?.deleted) return { state: prev, dropped: [DELETE_PATH], changed: false };
  const state: RecordState = prev
    ? { ...prev, val: canonValue(prev), canon: null, stamps: { ...prev.stamps }, texts: { ...(prev.texts ?? {}) } }
    : {
        id: change.id,
        kind: change.kind,
        val: {},
        canon: null,
        stamps: {},
        rev: 0,
        deleted: false,
        vdeleted: false,
        texts: {},
      };

  if (change.del) {
    state.deleted = true;
    state.vdeleted = true;
    state.val = {};
    state.texts = {};
    state.stamps = { [DELETE_PATH]: [p, save.device] };
    state.rev = p;
    return { state, dropped: [], changed: true };
  }

  const flat = flatten(state.val);
  const dropped: string[] = [];
  let changed = !prev && change.set !== undefined;
  const stampAt = (path: string) => {
    for (const k in state.stamps) if (isUnder(k, path)) delete state.stamps[k];
    state.stamps[path] = [p, save.device];
  };

  for (const path of change.unset ?? []) {
    if (prev && changedSince(prev.stamps, path, baseFor(change, save, path), save.device)) {
      dropped.push(path);
      continue;
    }
    clearAt(flat, path);
    stampAt(path);
    changed = true;
  }
  const set = change.set ?? {};
  for (const path in set) {
    if (prev && changedSince(prev.stamps, path, baseFor(change, save, path), save.device)) {
      dropped.push(path);
      continue;
    }
    clearAt(flat, path);
    flat[path] = set[path] as Json;
    stampAt(path);
    changed = true;
  }
  for (const path in change.text ?? {}) {
    const merged = mergeText([state.texts?.[path], change.text![path]]);
    state.texts![path] = merged.state;
    clearAt(flat, path);
    flat[path] = merged.text;
    state.stamps[path] = [p, save.device];
    changed = true;
  }
  if (!prev && !changed) return { state: undefined, dropped, changed: false };
  markEmptyCreation(state, prev, p, save.device);
  state.val = unflatten(flat);
  state.vdeleted = false;
  if (changed) state.rev = p;
  return { state, dropped, changed };
}

/** Optimistic local view: apply a pending change without checks. */
export function applyVisible(val: JsonObject, change: Change, texts: Record<string, string>) {
  const flat = flatten(val);
  for (const path of change.unset ?? []) clearAt(flat, path);
  const set = change.set ?? {};
  for (const path in set) {
    clearAt(flat, path);
    flat[path] = set[path] as Json;
  }
  for (const path in change.text ?? {}) {
    texts[path] = mergeText([texts[path], change.text![path]]).state;
    clearAt(flat, path);
    flat[path] = mergeText([texts[path]]).text;
  }
  return unflatten(flat);
}

export { fold } from "./fold";
