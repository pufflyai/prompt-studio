import { isDeepStrictEqual } from "node:util";
import { assetReferenceSchema, resourceActivityOwnerId } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { RecordKindDeclaration } from "pst-api-contracts/extension-kernel";
import type { LegacyRecordOwner, LegacyRecordRow } from "pst-db";
import { type OrderedOperation, type OrderedTextChange, openOrderedText, orderedBody } from "pst-sync/records";
import {
  applyVisible,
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
  type Schema,
  type Store,
  splitPath,
  valueAt,
  visible,
} from "pstdio-records";
import { publishedExtensionsId } from "../../features/extensions/publication/types";
import { assignmentId, deviceAutomationsOwnerId, parseAssignment } from "../core-records/automations";
import { kindName, recordId, requestHash } from "../records/identity";
import { artifactRecordKind } from "../shared-files/artifact-storage";
import { activityAddress, activityMapping } from "./activity";
import { artifactMapping } from "./artifacts";
import { withAsset } from "./assets";
import { coreOwnerRecord } from "./core-owner";
import type { stageLinks } from "./links";
import { publicationMapping } from "./publications";

export type RecordOwner = LegacyRecordOwner & {
  installed: boolean;
  privateReader?: string;
  schema: Schema;
  mappings: { kind: string; upgrade: NonNullable<RecordKindDeclaration["upgrade"]> }[];
};
const object = (value: Json): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export const parseAddress = (id: string) => {
  try {
    const parts = JSON.parse(id);
    if (Array.isArray(parts) && parts.every((p) => typeof p === "string")) return parts as string[];
  } catch {
    // Opaque record IDs predate namespaced storage.
  }
  return [];
};
export const address = (owner: RecordOwner, id: string) => {
  if (owner.extensionId === deviceAutomationsOwnerId)
    return { id: recordId("core", assignmentId(id)), kind: "core/automation" };
  if (owner.privateReader) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("Invalid private seen identity");
    return { id: recordId("core", `seen:${id}`), kind: "core/seen" };
  }
  if (owner.extensionId === resourceActivityOwnerId) return activityAddress(id);
  const ext = canonicalExtensionId(owner.extensionId);
  const [scope, project, type, name, key] = parseAddress(id);
  if (scope === "artifact-file") return { id: recordId(ext, id), kind: kindName(ext, artifactRecordKind) };
  const scoped = scope === "project" && project === owner.projectId;
  let kind = "legacy";
  if (owner.installed) {
    if (scoped && type === "collection" && key && name)
      kind = owner.mappings.find(({ upgrade }) => upgrade.collection === name)?.kind ?? name;
    else if (scoped && type === "kv" && name) {
      kind =
        owner.mappings.find(({ upgrade }) => upgrade.prefix !== undefined && name.startsWith(upgrade.prefix))?.kind ??
        owner.mappings.find(({ upgrade }) => upgrade.kv)?.kind ??
        "setting";
    } else
      kind =
        owner.mappings.find(({ upgrade }) => upgrade.prefix !== undefined && id.startsWith(upgrade.prefix))?.kind ??
        "legacy";
  }
  return { id: recordId(ext, id), kind: kindName(ext, kind) };
};

export const stamp = (record: RecordState) => {
  const paths = record.deleted ? ["#del"] : Object.keys(flatten(record.val));
  for (const path of paths.length ? paths : ["#exists"]) record.stamps[path] = [0, "legacy"];
  return record;
};

const sharedMap = (shared: Json) => {
  if (!object(shared) || shared.kind !== "map" || !object(shared.value) || Object.keys(shared).length !== 2)
    throw new Error("Unsupported legacy shared record channel");
  return shared.value;
};
// Keep the map separate from an ordinary value at the same address. Its owner
// decides which keys to promote, including when a later device brings old edits.
const importedValue = (value: Json, asset: Json, shared: Json) => {
  const wrapped: JsonObject = shared !== null && value === null ? {} : { value };
  const fields = withAsset(object(value) ? value : wrapped, asset);
  if (Object.hasOwn(fields, "$legacyMap")) throw new Error("Legacy value collides with reserved map address");
  return shared === null ? fields : { ...fields, $legacyMap: sharedMap(shared) };
};
const confirmed = (row: LegacyRecordRow, id: string, kind: string) => {
  if (!row.canonical) return;
  const record = emptyRecord(id, kind);
  if (row.canonical.deleted) {
    record.deleted = record.vdeleted = true;
    return stamp(record);
  }
  const body = orderedBody(row.canonical);
  if (!row.deleted && Object.keys(body.nativeSources).length && !row.native)
    throw new Error("Unsupported legacy canonical channel");
  record.val = importedValue(body.value, body.asset, body.shared);
  for (const [key, graph] of Object.entries(row.canonical.texts ?? {})) {
    if (!key.startsWith("/value/") || graph.pending.length) throw new Error("Unresolved legacy text history");
    const path = key.slice("/value".length);
    if (mergeText([graph.state]).text !== valueAt(record.val, path)) throw new Error("Legacy text mismatch");
    record.texts![path] = graph.state;
  }
  checkLimits([record]);
  return stamp(record);
};

const applyAsset = (change: Change, asset: Json) => {
  if (asset === null) {
    change.unset ??= [];
    change.unset.push("/$asset");
  } else {
    change.set ??= {};
    change.set["/$asset"] = assetReferenceSchema.parse(asset);
  }
};

type LegacyField = OrderedOperation["edits"][number]["changes"][number];
const applyMapField = (change: Change, keys: string[], field: LegacyField) => {
  if (!keys.length) {
    if ("set" in field && field.set !== null) {
      change.set = { ...change.set, ...flatten({ $legacyMap: sharedMap(field.set) }) };
    } else {
      change.unset ??= [];
      change.unset.push("/$legacyMap");
    }
    return;
  }
  if (keys[0] !== "value") throw new Error("Unsupported pending shared record channel");
  const path = joinPath("$legacyMap", ...keys.slice(1));
  if ("remove" in field) {
    change.unset ??= [];
    change.unset.push(path);
  } else {
    change.set ??= {};
    change.set[path] = field.set;
  }
};
const applyField = (change: Change, field: LegacyField) => {
  const [channel, ...keys] = field.path;
  if (channel === "asset" && !keys.length) {
    applyAsset(change, "remove" in field ? null : field.set);
    return;
  }
  if (channel === "shared") return applyMapField(change, keys, field);
  if (keys[0] === "$legacyMap") throw new Error("Legacy edit collides with reserved map address");
  if (keys[0] === "$asset") throw new Error("Legacy edit collides with reserved asset address");
  if (channel !== "value") {
    throw new Error("Unsupported pending record channel");
  }
  if (!keys.length) {
    if (!("set" in field)) throw new Error("Cannot unset a legacy record root");
    change.set = { ...change.set, ...flatten(importedValue(field.set, null, null)) };
  } else if ("remove" in field) {
    change.unset ??= [];
    change.unset.push(joinPath(...keys));
  } else {
    change.set ??= {};
    change.set[joinPath(...keys)] = field.set;
  }
};
// Only the self-contained state enters the new wire format. Keep the original
// seed and path with the change until replay has checked its provenance.
const sources = new WeakMap<Change, OrderedTextChange[]>();
const pendingChange = (owner: RecordOwner, edit: OrderedOperation["edits"][number]) => {
  const change: Change = address(owner, edit.recordId);
  if (edit.deleted) return { ...change, del: true as const };
  for (const field of edit.changes) applyField(change, field);
  if (edit.texts?.length) sources.set(change, edit.texts);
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
const completeTexts = async (id: string, row: LegacyRecordRow, canonical: RecordState | undefined, pending: Save[]) => {
  const states = { ...canonical?.texts };
  for (const save of pending) {
    for (const change of save.changes) {
      if (change.id !== id || !change.text) continue;
      for (const text of sources.get(change) ?? []) {
        const path = joinPath(...text.path.slice(1));
        const { state } = mergeText([states[path], text.update]);
        const { document } = await openOrderedText(
          row.recordId,
          row.canonical?.lifetime ?? "initial",
          text.path,
          row.canonical?.value ?? null,
          { state, seed: text.seed, pending: [] },
        );
        try {
          if (document.store.pendingStructs || document.store.pendingDs)
            throw new Error("Incomplete legacy text history");
          change.text[path] = states[path] = state;
        } finally {
          document.destroy();
        }
      }
      sources.delete(change);
    }
  }
};

const attachLinks = (
  record: RecordState,
  base: RecordState | undefined,
  pending: Save[],
  field: string | undefined,
  entries: JsonObject,
) => {
  if (!field || record.vdeleted) throw new Error("Legacy link requires a declared reference field");
  const parts = field.startsWith("/") ? splitPath(field) : field.split(".");
  const path = joinPath(...parts);
  const changes = pending.flatMap((s) => s.changes.filter((c) => c.id === record.id));
  const overlaps = (key: string) => key === path || key.startsWith(`${path}/`) || path.startsWith(`${key}/`);
  for (const change of changes) {
    if ([...Object.keys(change.set ?? {}), ...Object.keys(change.text ?? {}), ...(change.unset ?? [])].some(overlaps))
      throw new Error("Legacy pending edit overlaps references");
  }
  for (const key of Object.keys(flatten(record.val))) {
    if (overlaps(key)) throw new Error("Legacy link collides with existing data");
  }
  const set = flatten(entries, path);
  if (base) {
    base.val = applyVisible(base.val, { id: base.id, kind: base.kind, set }, {});
    base.stamps = {};
    stamp(base);
    checkLimits([base]);
  } else {
    const first = changes[0];
    if (!first || first.del) throw new Error("Missing legacy link creation");
    first.set = { ...first.set, ...set };
  }
  return visible(record.id, record.kind, base, pending)!;
};

const roomSave = ({ kind, id }: RecordState, row: LegacyRecordRow, schema: Schema, device: string) => {
  if (!row.native) return;
  const { fields, edits } = row.native;
  if (fields.some((field) => !schema[kind]?.text?.includes(field)))
    throw new Error("Undeclared legacy native text field");
  if (!Object.keys(edits).length) return;
  return {
    id: `room:${requestHash([device, id, edits])}`,
    device,
    base: 0,
    at: 0,
    changes: [{ id, kind, text: edits }],
  } satisfies Save;
};

const verifyAssignment = (id: string, record: RecordState, base?: RecordState) => {
  if (record.vdeleted || base?.deleted) throw new Error("Unexpected deleted device assignment");
  parseAssignment(assignmentId(id), record.val);
  if (base) parseAssignment(assignmentId(id), base.val);
};

const registerArtifact = (store: Store, kind: string) => {
  if (!store.schema[kind]) store.registerKinds({ [kind]: { indexes: [["id"]] } });
};

export const importRecord = async (
  owner: RecordOwner,
  row: LegacyRecordRow,
  queue: Map<string, Save[]>,
  joined: boolean,
  saves: Save[],
  device: string,
  store: Store,
  links?: Awaited<ReturnType<typeof stageLinks>>,
) => {
  const { id, kind } = address(owner, row.recordId);
  const base = confirmed(row, id, kind);
  const pending = queue.get(id) ?? [];
  queue.delete(id);
  if (pending.length) await completeTexts(id, row, base, pending);
  let record = visible(id, kind, base, pending);
  const expected = row.deleted ? {} : importedValue(row.value, row.asset, row.shared);
  if (!record || row.deleted !== record.vdeleted || (!row.deleted && !isDeepStrictEqual(record.val, expected)))
    throw new Error("Legacy visible record verification failed");
  const room = roomSave(record, row, owner.schema, device);
  if (room) {
    saves.push(room);
    pending.push(room);
    record = visible(id, kind, base, pending)!;
  }
  const entries = links?.entries(id);
  if (entries) record = attachLinks(record, base, pending, owner.schema[kind]?.refs, entries);
  if (owner.extensionId === publishedExtensionsId)
    record = coreOwnerRecord(publicationMapping(row.recordId), record, base, pending, stamp);
  if (owner.extensionId === resourceActivityOwnerId)
    record = coreOwnerRecord(activityMapping(owner.projectId, row.recordId, store), record, base, pending, stamp);
  if (owner.extensionId === deviceAutomationsOwnerId) verifyAssignment(row.recordId, record, base);
  if (kind.endsWith(`/${artifactRecordKind}`)) {
    registerArtifact(store, kind);
    record = coreOwnerRecord(
      artifactMapping(id, kind, row.recordId, row.native?.artifact?.key),
      record,
      base,
      pending,
      stamp,
    );
  }
  const principal = owner.privateReader;
  if (principal)
    record = coreOwnerRecord(
      {
        id,
        kind,
        immutable: false,
        value(revisions, deleted) {
          if (
            deleted ||
            !Object.keys(revisions).length ||
            Object.entries(revisions).some(
              ([device, n]) => !device || typeof n !== "string" || !/^(0|[1-9][0-9]{0,39})$/.test(n),
            )
          )
            throw new Error("Invalid private seen revisions");
          return { principal, revisions };
        },
      },
      record,
      base,
      pending,
      stamp,
    );
  checkLimits([record]);
  if (joined || !pending.length) return record;
  const settled = emptyRecord(record.id, record.kind);
  settled.deleted = settled.vdeleted = record.vdeleted;
  if (!record.vdeleted) {
    settled.val = record.val;
    settled.texts = record.optimisticTexts ?? record.texts;
  }
  return stamp(settled);
};
