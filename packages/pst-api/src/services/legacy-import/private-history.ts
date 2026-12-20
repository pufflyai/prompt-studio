import { isDeepStrictEqual } from "node:util";
import type { LegacyRecordSource } from "pstdio-db";
import { createSqliteCoreServices } from "pstdio-db/sqlite";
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
import { importFileRanges } from "pstdio-storage";
import { jsonSchema } from "pstdio-sync-contracts";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { historyQueueSchema, historySessionSchema, historyWorkspaceSchema } from "../core-records/history/kinds";
import { transcriptChunkBytes } from "../core-records/history/transcript";
import { recordAssetByteOwner } from "../record-storage/asset-identity";
import { recordId, requestHash } from "../records/identity";
import { privateFile } from "../records/space-file";
import { receivedTranscript, sessionHead } from "./received-transcript";
import { stagePending } from "./record-stage";
import { stamp } from "./record-values";

export const privatePlans = async (
  source: LegacyRecordSource,
  device: string,
  db: Parameters<typeof createSqliteCoreServices>[0],
  storageRoot: string,
) => {
  const groups = await source.privateGroups(device);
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
      signature: requestHash(["private-history-v4", group, device, storageRoot]),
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
const transcriptFor = async (plan: HistoryPlan, row: HistoryRow, fileId: Json | undefined) => {
  const head = row.kind === "sessions" ? sessionHead(row) : 0;
  if (row.deviceId !== plan.device && head) return receivedTranscript(plan, row, head);
  if (!head && (fileId === null || fileId === undefined)) return null;
  if (row.deviceId !== plan.device || typeof fileId !== "string" || !fileId)
    throw new Error("Unresolved remote history transcript");
  const { local, userId, projectId } = plan;
  const session = row.kind === "sessions";
  const source = session ? local.sessions.get(row.id) : local.workspaces.get(row.id);
  const claim = local.history.owner(session ? "session" : "workspace", row.id);
  const file = local.files.get(fileId);
  if (
    !claim ||
    claim.projectId !== projectId ||
    historyOwnerKey(claim.owner) !== userId ||
    !source ||
    source.project_id !== projectId ||
    ("session_file_id" in source ? source.session_file_id : source.startup_log_file_id) !== fileId ||
    !file ||
    file.project_id !== projectId ||
    !file.hash
  )
    throw new Error("Private history file ownership mismatch");
  const owner = recordAssetByteOwner({ projectId, ownerId: "core", space: { type: "private", userId } });
  return importFileRanges(
    plan.storageRoot,
    owner,
    {
      id: fileId,
      storagePath: file.storage_path,
      byteLength: file.size_bytes,
      sha256: file.hash,
      mediaType: file.mime_type ?? "application/octet-stream",
    },
    transcriptChunkBytes,
  );
};
const body = async (plan: HistoryPlan, row: HistoryRow, value: Json) => {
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
  if (value.anchors_json && !isDeepStrictEqual(value.anchors_json, []))
    throw new Error("Private history needs link conversion");
  const fields = { ...source, row: value, updatedAt: value.updated_at, archived: value.archived };
  return row.kind === "sessions"
    ? historySessionSchema.parse({
        ...fields,
        workspaceId: value.workspace_id ?? null,
        transcript: await transcriptFor(plan, row, value.session_file_id),
      })
    : historyWorkspaceSchema.parse({
        ...fields,
        startupLog: await transcriptFor(plan, row, value.startup_log_file_id),
      });
};
const asJson = (value: unknown) => jsonSchema.parse(value) as JsonObject;

type OrderedSave = { save: Save; sequence: bigint };
const pendingChanges = (
  plan: HistoryPlan,
  row: HistoryRow,
  id: string,
  kind: string,
  value: Awaited<ReturnType<typeof body>>,
) => {
  const changes: OrderedSave[] = [];
  if (row.pendingId && row.sequence !== null)
    changes.push({
      sequence: row.sequence,
      save: {
        id: row.pendingId,
        device: plan.device,
        base: 0,
        at: 0,
        changes: [value ? { id, kind, set: flatten(asJson(value)) } : { id, kind, del: true }],
      },
    });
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
const convert = async (plan: HistoryPlan, row: HistoryRow, saves: OrderedSave[]) => {
  const name = historyKind(row.kind);
  const id = recordId("core", historyItemId(name, row.deviceId, row.id));
  const kind = `core/history-${name}`;
  const base = row.hasSource ? emptyRecord(id, kind) : undefined;
  if (base) {
    const value = await body(plan, row, row.previous);
    if (value) base.val = asJson(value);
    else base.deleted = base.vdeleted = true;
    stamp(base);
    checkLimits([base]);
  }
  if (!row.pendingId && !row.markers.length) {
    if (!base) throw new Error("Missing private history source");
    return base;
  }
  const value = await body(plan, row, row.value);
  const changes = pendingChanges(plan, row, id, kind, value);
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

const bySequence = (a: OrderedSave, b: OrderedSave) => Number(a.sequence - b.sequence);
export const stagePrivateHistory = async (store: Store, plan: HistoryPlan) => {
  const prefix = Number(store.meta().legacy?.rows ?? 0);
  const ordered: OrderedSave[] = [];
  let offset = 0;
  for await (const page of plan.source.privatePages(plan.owner.id)) {
    const puts = [];
    for (const row of page) puts.push(await convert(plan, row, ordered));
    const rows = offset + puts.length;
    if (offset >= prefix) {
      if (new Set(puts.map((item) => item.id)).size !== puts.length || puts.some((item) => store.get(item.id)))
        throw new Error("Duplicate private history item");
      store.commit({ puts, meta: { legacy: { ...store.meta().legacy, rows } } });
    } else if (rows > prefix) throw new Error("Incomplete private history page");
    for (const item of puts)
      if (!isDeepStrictEqual(store.get(item.id), item)) throw new Error("Private history verification failed");
    offset = rows;
  }
  const saves = ordered.sort(bySequence).map((item) => item.save);
  if (offset !== plan.count || offset < prefix || new Set(saves.map((save) => save.id)).size !== saves.length)
    throw new Error("Private history count mismatch");
  stagePending(store, saves);
  return { items: offset, pending: saves.length };
};
