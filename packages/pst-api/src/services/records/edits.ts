import type { RecordEdit, RecordTextOperation } from "pstdio-api-contracts/extension-kernel";
import type { Change, Json, JsonObject, RecordState } from "pstdio-records";
import { applyVisible, joinPath, mergeText, splitPath, textEdit, valueAt, valueChange } from "pstdio-records";
import { kindName, localId, recordId } from "./identity";
import { coreReferenceTarget, localReferenceTarget } from "./references";
import type { SpaceHandle } from "./service";

const parts = (field: string) => (field.startsWith("/") ? splitPath(field) : field.split("."));
const object = (value: Json | undefined) =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : undefined;
const linkKey = (key: string, owner: string, encode: boolean, value?: Json) => {
  const index = key.indexOf(":");
  if (index < 1) return key;
  const id = key.slice(index + 1);
  if (localReferenceTarget(value, id) || coreReferenceTarget(value, id, owner)) return key;
  return `${key.slice(0, index)}:${encode ? recordId(owner, id) : localId(owner, id)}`;
};
const refMap = (value: Json, owner: string, encode: boolean) => {
  const map = object(value);
  if (!map) return value;
  return Object.fromEntries(Object.entries(map).map(([key, entry]) => [linkKey(key, owner, encode, entry), entry]));
};
export const rewriteRefs = (value: JsonObject, field: string | undefined, owner: string, encode: boolean) => {
  const next = structuredClone(value);
  if (!field) return next;
  const path = parts(field);
  let node: JsonObject = next;
  for (const key of path.slice(0, -1)) {
    const child = object(node[key]);
    if (!child) return next;
    node = child;
  }
  const key = path.at(-1)!;
  if (node[key] !== undefined) node[key] = refMap(node[key], owner, encode);
  return next;
};
const rewritePointer = (
  pointer: string,
  field: string | undefined,
  owner: string,
  before?: RecordState,
  value?: Json,
) => {
  if (!field) return pointer;
  const root = parts(field);
  const path = splitPath(pointer);
  if (path.length > root.length && root.every((part, index) => part === path[index])) {
    const key = path[root.length]!;
    const old = valueAt(before?.val ?? {}, joinPath(...root, key));
    const target = key.slice(key.indexOf(":") + 1);
    const entry = localReferenceTarget(value, target) || coreReferenceTarget(value, target, owner) ? value : old;
    path[root.length] = linkKey(key, owner, true, entry);
  }
  return joinPath(...path);
};

interface Preparation {
  handle: SpaceHandle;
  owner: string;
  current: Map<string, RecordState | undefined>;
  texts: Map<string, string>;
}
const textState = (context: Preparation, id: string, path: string) =>
  context.texts.get(`${id}\0${path}`) ?? context.handle.replica.textState(id, path);
const applyText = (initial: Json | undefined, operations: RecordTextOperation[]) => {
  let value = initial ?? "";
  if (typeof value !== "string") throw new Error("Collaborative text requires a string");
  for (const operation of operations) {
    if (!Number.isInteger(operation.index) || operation.index < 0 || operation.index > value.length)
      throw new Error("Invalid text operation index");
    if (operation.kind === "text.insert")
      value = value.slice(0, operation.index) + operation.text + value.slice(operation.index);
    else {
      if (!Number.isInteger(operation.count) || operation.count < 0 || operation.index + operation.count > value.length)
        throw new Error("Invalid text deletion length");
      value = value.slice(0, operation.index) + value.slice(operation.index + operation.count);
    }
  }
  return value;
};
const partialChange = (
  context: Preparation,
  edit: Exclude<RecordEdit, { replace: JsonObject } | { delete: true }>,
  id: string,
  kind: string,
  before: RecordState | undefined,
) => {
  const definition = context.handle.store.schema[kind]!;
  const change: Change = { id, kind };
  if (edit.set)
    change.set = Object.fromEntries(
      Object.entries(edit.set).map(([path, value]) => {
        const same = definition.refs && JSON.stringify(splitPath(path)) === JSON.stringify(parts(definition.refs));
        return [
          rewritePointer(path, definition.refs, context.owner, before, value),
          same ? refMap(value, context.owner, true) : value,
        ];
      }),
    );
  if (edit.unset) change.unset = edit.unset.map((path) => rewritePointer(path, definition.refs, context.owner, before));
  for (const [path, operations] of Object.entries(edit.text ?? {})) {
    if (!definition.text?.includes(path)) throw new Error(`Undeclared text field: ${path}`);
    change.text ??= {};
    change.text[path] = textEdit(textState(context, id, path), applyText(valueAt(before?.val ?? {}, path), operations));
  }
  return change;
};
const compile = (context: Preparation, edit: RecordEdit, id: string, kind: string, before: RecordState | undefined) => {
  if ("replace" in edit)
    return valueChange(
      id,
      kind,
      rewriteRefs(edit.replace, context.handle.store.schema[kind]?.refs, context.owner, true),
      before,
      context.handle.store.schema,
      (path) => textState(context, id, path),
    );
  if ("delete" in edit) return { id, kind, del: true } satisfies Change;
  return partialChange(context, edit, id, kind, before);
};
const advance = (context: Preparation, change: Change, before: RecordState | undefined) => {
  for (const [path, update] of Object.entries(change.text ?? {})) {
    const full = mergeText([textState(context, change.id, path), update]).state;
    context.texts.set(`${change.id}\0${path}`, full);
    change.text![path] = full;
  }
  const visibleTexts: Record<string, string> = {};
  for (const path of context.handle.store.schema[change.kind]?.text ?? []) {
    const state = textState(context, change.id, path);
    if (state !== undefined) visibleTexts[path] = state;
  }
  const next: RecordState = {
    id: change.id,
    kind: change.kind,
    val: change.del ? {} : applyVisible(before?.val ?? {}, change, visibleTexts),
    canon: null,
    stamps: before?.stamps ?? {},
    rev: before?.rev ?? 0,
    deleted: before?.deleted ?? false,
    vdeleted: !!change.del || !!before?.vdeleted,
  };
  context.current.set(change.id, next);
};
export const prepareEdits = (handle: SpaceHandle, owner: string, edits: RecordEdit[]) => {
  const context: Preparation = { handle, owner, current: new Map(), texts: new Map() };
  const changes: Change[] = [];
  for (const edit of edits) {
    const id = recordId(owner, edit.id);
    const kind = kindName(owner, edit.kind);
    if (!handle.store.schema[kind]) throw new Error(`Undeclared record kind: ${edit.kind}`);
    const before = context.current.has(id) ? context.current.get(id) : handle.store.get(id);
    const change = compile(context, edit, id, kind, before);
    if (!change) continue;
    advance(context, change, before);
    changes.push(change);
  }
  return changes;
};
