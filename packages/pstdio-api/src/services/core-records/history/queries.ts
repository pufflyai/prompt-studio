import type { RecordCursor, RecordView, RecordWindowQuery } from "pstdio-api-contracts/extension-kernel";
import type { HistorySourceOwner } from "pstdio-db/sqlite";
import { storageLimits } from "pstdio-sync-contracts";
import type { z } from "zod";
import type { RecordsService } from "../../records/types";
import { historyItemId, historyOwnerKey } from "./identity";
import { historyQueueSchema, historySessionSchema, historyWorkspaceSchema } from "./kinds";
import { readTranscript } from "./transcript";

export interface HistoryQueryInput {
  records: RecordsService;
  projectId: string;
  owner: HistorySourceOwner;
  deviceId: string;
  signal?: AbortSignal;
}
export interface HistoryListOptions {
  limit?: number;
  after?: RecordCursor;
  deviceId?: string;
  archived?: boolean;
  count?: boolean;
}

export const createHistoryQueries = (input: HistoryQueryInput) => {
  const userId = historyOwnerKey(input.owner);
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal;
  const owner = {
    projectId: input.projectId,
    ownerId: "core",
    space: { type: "private" as const, userId },
    signal,
  };
  const records = input.records.forOwner(owner);
  const assets = input.records.forAssets(owner);
  const parse = <T extends { projectId: string; userId: string; deviceId: string; entityId: string }>(
    record: RecordView,
    kind: string,
    schema: z.ZodType<T>,
  ) => {
    const value = schema.parse(record.value);
    if (
      record.kind !== `history-${kind}` ||
      value.projectId !== input.projectId ||
      value.userId !== userId ||
      record.id !== historyItemId(kind, value.deviceId, value.entityId)
    )
      throw new Error("History record does not match its private scope or identity");
    return value;
  };
  const list = async <T extends { projectId: string; userId: string; deviceId: string; entityId: string }>(
    kind: "session" | "workspace",
    schema: z.ZodType<T>,
    options: HistoryListOptions,
    workspaceId?: string,
  ) => {
    signal.throwIfAborted();
    const limit = options.limit ?? storageLimits.queryDefaultLimit;
    if (!Number.isInteger(limit) || limit < 1 || limit > storageLimits.queryLimit)
      throw new Error("Invalid history query page");
    // Relation anchors may be durable before an app-row snapshot exists. Filter before paging/counting.
    const where: NonNullable<RecordWindowQuery["where"]> = { "/projectId": input.projectId };
    if (options.deviceId !== undefined) where["/deviceId"] = options.deviceId;
    if (options.archived !== undefined) where["/archived"] = options.archived;
    if (workspaceId !== undefined) where["/workspaceId"] = workspaceId;
    const window = await records.query({
      kind: `history-${kind}`,
      where,
      orderBy: "/updatedAt",
      desc: true,
      limit,
      after: options.after,
      count: options.count,
    });
    signal.throwIfAborted();
    return { ...window, rows: window.rows.map((row) => parse(row, kind, schema)) };
  };
  const get = async <T extends { projectId: string; userId: string; deviceId: string; entityId: string }>(
    kind: string,
    schema: z.ZodType<T>,
    entityId: string,
    deviceId = input.deviceId,
  ) => {
    signal.throwIfAborted();
    const row = await records.get(historyItemId(kind, deviceId, entityId));
    signal.throwIfAborted();
    return row && row.value.projectId !== undefined ? parse(row, kind, schema) : undefined;
  };
  return {
    sessions: (options: HistoryListOptions & { workspaceId?: string } = {}) =>
      list("session", historySessionSchema, options, options.workspaceId),
    workspaces: (options: HistoryListOptions = {}) => list("workspace", historyWorkspaceSchema, options),
    session: (entityId: string, deviceId?: string) => get("session", historySessionSchema, entityId, deviceId),
    workspace: (entityId: string, deviceId?: string) => get("workspace", historyWorkspaceSchema, entityId, deviceId),
    async queue(entityId: string, deviceId?: string) {
      return (await get("queue", historyQueueSchema, entityId, deviceId))?.requests ?? [];
    },
    async transcript(entityId: string, deviceId?: string) {
      const session = await get("session", historySessionSchema, entityId, deviceId);
      return session?.transcript ? readTranscript(session.transcript, assets, signal) : undefined;
    },
    async startupLog(entityId: string, deviceId?: string) {
      const workspace = await get("workspace", historyWorkspaceSchema, entityId, deviceId);
      return workspace?.startupLog ? readTranscript(workspace.startupLog, assets, signal) : undefined;
    },
    close: () => controller.abort(new Error("History queries closed")),
  };
};
