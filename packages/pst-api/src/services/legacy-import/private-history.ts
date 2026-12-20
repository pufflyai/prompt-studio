import { isDeepStrictEqual } from "node:util";
import type { LegacyRecordSource } from "pst-db";
import { createSqliteCoreServices } from "pst-db/sqlite";
import { jsonSchema } from "pst-sync-contracts";
import {
  checkLimits,
  emptyRecord,
  flatten,
  type Json,
  type JsonObject,
  type Save,
  type Store,
  visible,
} from "pstdio-records";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { historyQueueSchema, historySessionSchema, historyWorkspaceSchema } from "../core-records/history/kinds";
import { recordId, requestHash } from "../records/identity";
import { privateFile } from "../records/space-file";
import { verifyHistoryLinks } from "./device-links";
import { reconcileTranscript, transcriptFor } from "./local-transcript";
import { type PrivateLinks, privateLinks } from "./private-links";
import { stagePending } from "./record-stage";
import { stamp } from "./record-values";
import { privateGroupsWithSeen, privateLocalKinds, seenPages } from "./seen";

export const privatePlans = async (
  source: LegacyRecordSource,
  device: string,
  db: Parameters<typeof createSqliteCoreServices>[0],
  storageRoot: string,
) => {
  const groups = await privateGroupsWithSeen(source, device);
  const local = createSqliteCoreServices(db);
  return groups.map((group) => {
    const userId = historyOwnerKey(group);
    return {
      ...group,
      source,
      device,
      local,
      storageRoot,
      userId,
      projectId: group.owner.projectId,
      file: privateFile(userId),
      signature: requestHash(["private-history-v9", group, device, storageRoot]),
    };
  });
};
export type HistoryPlan = Awaited<ReturnType<typeof privatePlans>>[number];
export type HistoryRow =
  ReturnType<LegacyRecordSource["privatePages"]> extends AsyncGenerator<(infer Row)[]> ? Row : never;
const historyKind = (kind: string) => {
  if (kind === "sessions") return "session";
  if (kind === "workspaces") return "workspace";
  if (kind === "queues") return "queue";
  throw new Error("Unconverted private history kind");
};
const body = async (plan: HistoryPlan, row: HistoryRow, value: Json, references: PrivateLinks, published: boolean) => {
  const source = {
    projectId: plan.projectId,
    userId: plan.userId,
    deviceId: row.deviceId,
    entityId: row.id,
    revision: 1,
  };
  if (value === null) return row.kind === "queues" ? { ...source, requests: [] } : null;
  if (!value || typeof value !== "object" || Array.isArray(value) || value.id !== row.id)
    throw new Error("Invalid private history row");
  const device = value.device;
  if (
    !device ||
    typeof device !== "object" ||
    Array.isArray(device) ||
    device.id !== row.deviceId ||
    device.ownerId !== plan.accountId
  )
    throw new Error("Private history account mismatch");
  if (row.kind === "queues") {
    const queue = historyQueueSchema.parse({ ...source, requests: value.requests });
    if (!isDeepStrictEqual(queue.requests, value.requests)) throw new Error("Invalid private queue");
    return queue;
  }
  const links = references(row, value.anchors_json, published);
  const fields = { ...source, row: value, updatedAt: value.updated_at, archived: value.archived };
  const snapshot =
    row.kind === "sessions"
      ? historySessionSchema.parse({
          ...fields,
          workspaceId: value.workspace_id ?? null,
          transcript: await transcriptFor(plan, row, value.session_file_id),
        })
      : historyWorkspaceSchema.parse({
          ...fields,
          startupLog: await transcriptFor(plan, row, value.startup_log_file_id),
        });
  return { ...snapshot, ...links };
};
const asJson = (value: unknown) => jsonSchema.parse(value) as JsonObject;

type OrderedSave = { save: Save; sequence: bigint | null };
const pendingChanges = (
  plan: HistoryPlan,
  row: HistoryRow,
  id: string,
  kind: string,
  value: Awaited<ReturnType<typeof body>>,
  previous: JsonObject | undefined,
) => {
  const changes: OrderedSave[] = [];
  if (row.pendingId && row.sequence !== null) {
    const set = value ? flatten(asJson(value)) : {};
    const unset = Object.keys(flatten(previous ?? {})).filter((key) => !Object.hasOwn(set, key));
    changes.push({
      sequence: row.sequence,
      save: {
        id: row.pendingId,
        device: plan.device,
        base: 0,
        at: 0,
        changes: [value ? { id, kind, set, ...(unset.length ? { unset } : {}) } : { id, kind, del: true }],
      },
    });
  }
  for (const marker of row.markers) {
    if (!value || !("workspaceId" in value) || (!row.hasSource && (!row.sequence || marker.sequence < row.sequence)))
      throw new Error("Unresolved pending session projection");
    const set: JsonObject =
      marker.kind === "workspace_sessions"
        ? { "/workspaceId": value.workspaceId, "/row/workspace_id": value.workspaceId }
        : { "/transcript": asJson(value).transcript! };
    changes.push({
      sequence: marker.sequence,
      save: { id: marker.pendingId, device: plan.device, base: 0, at: 0, changes: [{ id, kind, set }] },
    });
  }
  changes.sort(bySequence);
  return changes;
};
const verifyReferences = (row: HistoryRow, references: PrivateLinks, links: Json | undefined) => {
  if (row.kind !== "queues" && row.value && typeof row.value === "object" && !Array.isArray(row.value)) {
    const current = references(row, row.value.anchors_json, false);
    if (!isDeepStrictEqual(current.links, links)) throw new Error("Private history reference changed without an edit");
  }
};
const convert = async (plan: HistoryPlan, row: HistoryRow, saves: OrderedSave[], references: PrivateLinks) => {
  const name = historyKind(row.kind);
  const id = recordId("core", historyItemId(name, row.deviceId, row.id));
  const kind = `core/history-${name}`;
  const base = row.hasSource ? emptyRecord(id, kind) : undefined;
  let draft: Save | undefined;
  if (base) {
    const value = await body(plan, row, row.previous, references, true);
    if (value) {
      base.val = asJson(value);
      if ("transcript" in value) draft = await reconcileTranscript(plan, row, base, value.transcript);
    } else base.deleted = base.vdeleted = true;
    stamp(base);
    checkLimits([base]);
  }
  if (!draft && !row.pendingId && !row.markers.length) {
    if (!base) throw new Error("Missing private history source");
    verifyReferences(row, references, base.val.links);
    return base;
  }
  const value = await body(plan, row, row.value, references, false);
  const changes = pendingChanges(plan, row, id, kind, value, base?.val);
  if (draft) changes.push({ sequence: null, save: draft });
  const item = visible(
    id,
    kind,
    base,
    changes.map((change) => change.save),
  );
  if (!item || item.vdeleted !== (value === null) || (value && !isDeepStrictEqual(item.val, asJson(value))))
    throw new Error("Pending private history verification failed");
  checkLimits([item]);
  saves.push(...changes);
  return item;
};

const verifyPage = (store: Store, puts: Awaited<ReturnType<typeof convert>>[]) => {
  for (const item of puts) {
    if (!isDeepStrictEqual(store.get(item.id), item)) throw new Error("Private history verification failed");
    verifyHistoryLinks(store, item.id, item.vdeleted ? {} : item.val);
  }
};

const bySequence = (a: OrderedSave, b: OrderedSave) => {
  if (a.sequence === null) return Number(b.sequence !== null);
  return b.sequence === null ? -1 : Number(a.sequence - b.sequence);
};
export const stagePrivateHistory = async (store: Store, plan: HistoryPlan) => {
  const prefix = Number(store.meta().legacy?.rows ?? 0);
  const localOnlyKinds = privateLocalKinds(plan);
  if (prefix && !isDeepStrictEqual(store.meta().legacy?.localOnlyKinds, localOnlyKinds))
    throw new Error("Invalid private local-only ownership");
  const ordered: OrderedSave[] = [];
  const references = await privateLinks(store, plan);
  let offset = 0;
  const stage = (puts: Awaited<ReturnType<typeof convert>>[]) => {
    const rows = offset + puts.length;
    if (offset >= prefix) {
      if (new Set(puts.map((item) => item.id)).size !== puts.length || puts.some((item) => store.get(item.id)))
        throw new Error("Duplicate private history item");
      store.commit({ puts, meta: { legacy: { ...store.meta().legacy, rows, localOnlyKinds } } });
    } else if (rows > prefix) throw new Error("Incomplete private history page");
    verifyPage(store, puts);
    offset = rows;
  };
  for await (const page of plan.source.privatePages(plan.owner.id)) {
    const puts = [];
    for (const row of page) puts.push(await convert(plan, row, ordered, references));
    stage(puts);
  }
  if (offset !== plan.count) throw new Error("Private history source count mismatch");
  const seen: Save[] = [];
  for await (const page of seenPages(store, plan, seen)) stage(page);
  const saves = ordered
    .sort(bySequence)
    .map((item) => item.save)
    .concat(seen);
  if (
    offset !== plan.count + (plan.seen?.live ?? 0) ||
    offset < prefix ||
    new Set(saves.map((save) => save.id)).size !== saves.length
  )
    throw new Error("Private history count mismatch");
  stagePending(store, saves);
  return { items: offset, pending: saves.length };
};
