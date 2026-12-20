import { isDeepStrictEqual } from "node:util";
import type { LegacyRecordSource } from "pstdio-db";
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
import { jsonSchema } from "pstdio-sync-contracts";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { historyQueueSchema, historySessionSchema, historyWorkspaceSchema } from "../core-records/history/kinds";
import { recordId, requestHash } from "../records/identity";
import { privateFile } from "../records/space-file";
import { stagePending } from "./record-stage";
import { stamp } from "./record-values";

export const privatePlans = async (source: LegacyRecordSource, device: string) => {
  const groups = await source.privateGroups(device);
  return groups.map((group) => {
    const userId = historyOwnerKey(group);
    return {
      ...group,
      source,
      device,
      userId,
      projectId: group.owner.projectId,
      file: privateFile(userId),
      signature: requestHash(["private-history-v1", group, device]),
    };
  });
};
export type HistoryPlan = Awaited<ReturnType<typeof privatePlans>>[number];
type Row = ReturnType<LegacyRecordSource["privatePages"]> extends AsyncGenerator<(infer Row)[]> ? Row : never;
const historyKind = (kind: string) => {
  if (kind === "sessions") return "session";
  if (kind === "workspaces") return "workspace";
  if (kind === "queues") return "queue";
  throw new Error("Unconverted private history kind");
};
const body = (plan: HistoryPlan, row: Row, value: Json) => {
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
  if (
    (value.anchors_json && !isDeepStrictEqual(value.anchors_json, [])) ||
    value.session_file_id ||
    value.startup_log_file_id
  )
    throw new Error("Private history needs link or transcript conversion");
  const fields = { ...source, row: value, updatedAt: value.updated_at, archived: value.archived };
  return row.kind === "sessions"
    ? historySessionSchema.parse({ ...fields, workspaceId: value.workspace_id ?? null, transcript: null })
    : historyWorkspaceSchema.parse({ ...fields, startupLog: null });
};
const asJson = (value: unknown) => jsonSchema.parse(value) as JsonObject;

const convert = (plan: HistoryPlan, row: Row, saves: Save[]) => {
  const name = historyKind(row.kind);
  const id = recordId("core", historyItemId(name, row.deviceId, row.id));
  const kind = `core/history-${name}`;
  const base = row.hasSource ? emptyRecord(id, kind) : undefined;
  if (base) {
    const value = body(plan, row, row.previous);
    if (value) base.val = asJson(value);
    else base.deleted = base.vdeleted = true;
    stamp(base);
    checkLimits([base]);
  }
  if (!row.pendingId) {
    if (!base) throw new Error("Missing private history source");
    return base;
  }
  const value = body(plan, row, row.value);
  const save: Save = {
    id: row.pendingId,
    device: plan.device,
    base: 0,
    at: 0,
    changes: [value ? { id, kind, set: flatten(asJson(value)) } : { id, kind, del: true }],
  };
  const item = visible(id, kind, base, [save]);
  if (!item || item.vdeleted !== (value === null) || (value && !isDeepStrictEqual(item.val, asJson(value))))
    throw new Error("Pending private history verification failed");
  checkLimits([item]);
  saves.push(save);
  return item;
};

export const stagePrivateHistory = async (store: Store, plan: HistoryPlan) => {
  const prefix = Number(store.meta().legacy?.rows ?? 0);
  const saves: Save[] = [];
  let offset = 0;
  for await (const page of plan.source.privatePages(plan.owner.id)) {
    const puts = page.map((row) => convert(plan, row, saves));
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
  if (offset !== plan.count || offset < prefix || new Set(saves.map((save) => save.id)).size !== saves.length)
    throw new Error("Private history count mismatch");
  stagePending(store, saves);
  return { items: offset, pending: saves.length };
};
