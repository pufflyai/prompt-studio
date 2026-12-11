import type {
  RecordEdit,
  RecordKindDeclaration,
  RecordKindDeclarations,
  RecordTextOperation,
} from "pstdio-api-contracts/extension-kernel";
import {
  applyVisible,
  type Change,
  type Json,
  type JsonObject,
  joinPath,
  mergeText,
  type RecordState,
  type Replica,
  splitPath,
  textEdit,
  valueAt,
  valueChange,
} from "pstdio-records";

const textValue = (value: Json | undefined, operations: RecordTextOperation[]) => {
  if (value !== undefined && typeof value !== "string") throw new Error("Collaborative text requires a string");
  let next = value ?? "";
  for (const operation of operations) {
    if (!Number.isInteger(operation.index) || operation.index < 0 || operation.index > next.length)
      throw new Error("Invalid text operation index");
    if (operation.kind === "text.insert")
      next = next.slice(0, operation.index) + operation.text + next.slice(operation.index);
    else {
      if (!Number.isInteger(operation.count) || operation.count < 0 || operation.index + operation.count > next.length)
        throw new Error("Invalid text deletion length");
      next = next.slice(0, operation.index) + next.slice(operation.index + operation.count);
    }
  }
  return next;
};
const pathOf = (field: string) => (field.startsWith("/") ? splitPath(field) : field.split("."));
const refKey = (key: string, owner: string, encode: boolean) => {
  const index = key.indexOf(":");
  if (index < 1) return key;
  const id = key.slice(index + 1);
  const local = id.startsWith(`${owner}:`) ? id.slice(owner.length + 1) : id;
  return `${key.slice(0, index)}:${encode ? `${owner}:${id}` : local}`;
};
export const memoryRecordValue = (value: JsonObject, refs: string | undefined, owner: string, encode: boolean) => {
  const next = structuredClone(value);
  if (!refs) return next;
  const path = pathOf(refs);
  let node: Json = next;
  for (const key of path.slice(0, -1)) {
    if (!node || typeof node !== "object" || Array.isArray(node)) return next;
    node = node[key]!;
  }
  if (!node || typeof node !== "object" || Array.isArray(node)) return next;
  const key = path.at(-1)!;
  const map = node[key];
  if (map && typeof map === "object" && !Array.isArray(map))
    node[key] = Object.fromEntries(Object.entries(map).map(([key, value]) => [refKey(key, owner, encode), value]));
  return next;
};

const partialEdit = (input: {
  edit: Exclude<RecordEdit, { replace: JsonObject } | { delete: true }>;
  definition: RecordKindDeclaration;
  owner: string;
  id: string;
  kind: string;
  before: RecordState | undefined;
  state(path: string): string | undefined;
}) => {
  const { edit, definition, owner, id, kind, before, state } = input;
  const pointer = (path: string) => {
    if (!definition.refs) return path;
    const prefix = pathOf(definition.refs),
      parts = splitPath(path);
    if (parts.length > prefix.length && prefix.every((key, index) => parts[index] === key))
      parts[prefix.length] = refKey(parts[prefix.length]!, owner, true);
    return joinPath(...parts);
  };
  const mapSet = (path: string, value: Json) => {
    if (!definition.refs || JSON.stringify(splitPath(path)) !== JSON.stringify(pathOf(definition.refs))) return value;
    return value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).map(([key, value]) => [refKey(key, owner, true), value]))
      : value;
  };
  const change: Change = {
    id,
    kind,
    ...(edit.set && {
      set: Object.fromEntries(Object.entries(edit.set).map(([path, value]) => [pointer(path), mapSet(path, value)])),
    }),
    ...(edit.unset && { unset: edit.unset.map(pointer) }),
  };
  for (const [path, operations] of Object.entries(edit.text ?? {})) {
    if (!definition.text?.includes(path)) throw new Error(`Undeclared text field: ${path}`);
    change.text ??= {};
    change.text[path] = textEdit(state(path), textValue(valueAt(before?.val ?? {}, path), operations));
  }
  return change;
};

const visibleValue = (
  before: RecordState | undefined,
  change: Change,
  fields: readonly string[],
  state: (path: string) => string | undefined,
) =>
  change.del
    ? {}
    : applyVisible(
        before?.val ?? {},
        change,
        Object.fromEntries(fields.flatMap((path) => (state(path) ? [[path, state(path)!]] : []))),
      );

/** Compile the public edit syntax; merge, limits, atomicity and ordering stay in Replica. */
export const compileMemoryRecordEdits = (
  replica: Replica,
  owner: string,
  kinds: RecordKindDeclarations,
  edits: RecordEdit[],
) => {
  const current = new Map<string, RecordState>();
  const states = new Map<string, string>();
  const changes: Change[] = [];
  for (const edit of edits) {
    const definition = kinds[edit.kind];
    if (!definition) throw new Error(`Undeclared record kind: ${edit.kind}`);
    if (typeof edit.id !== "string" || !edit.id || edit.id.includes("\0"))
      throw new Error("Record ID must be nonempty text");
    const id = `${owner}:${edit.id}`,
      kind = `${owner}/${edit.kind}`;
    const before = current.get(id) ?? replica.store.get(id);
    const state = (path: string) => states.get(`${id}\0${path}`) ?? replica.textState(id, path);
    let change: Change | null;
    if ("replace" in edit)
      change = valueChange(
        id,
        kind,
        memoryRecordValue(edit.replace, definition.refs, owner, true),
        before,
        replica.schema,
        state,
      );
    else if ("delete" in edit) change = { id, kind, del: true };
    else {
      change = partialEdit({ edit, definition, owner, id, kind, before, state });
    }
    if (!change) continue;
    for (const [path, update] of Object.entries(change.text ?? {})) {
      const full = mergeText([state(path), update]).state;
      states.set(`${id}\0${path}`, full);
      change.text![path] = full;
    }
    current.set(id, {
      id,
      kind,
      val: visibleValue(before, change, definition.text ?? [], state),
      canon: null,
      rev: before?.rev ?? 0,
      stamps: before?.stamps ?? {},
      deleted: before?.deleted ?? false,
      vdeleted: !!change.del || !!before?.vdeleted,
    });
    changes.push(change);
  }
  return changes;
};
