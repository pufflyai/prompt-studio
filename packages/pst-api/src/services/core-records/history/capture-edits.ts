import type { ApprovalRequest } from "pst-api-contracts";
import type { ExtensionAssetsApi, RecordEdit } from "pst-api-contracts/extension-kernel";
import type { HistoryCapture } from "pst-db/sqlite";
import { jsonSchema } from "pst-sync-contracts";
import { sharedQueue } from "../../personal-history/queue-snapshot";
import { historyIdentity, historyItemId } from "./identity";
import { historyQueueSchema, historySessionSchema, historyWorkspaceSchema } from "./kinds";
import { stageTranscript } from "./transcript";

export interface HistorySource {
  projectId: string;
  /** Exact opaque historyOwnerKey namespace, not a bare account ID. */
  userId: string;
  deviceId: string;
  entityId: string;
  revision: number;
}
const objectValue = (value: unknown) => {
  const json = jsonSchema.parse(value);
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("Invalid history record");
  return json;
};
// App captures own these top-level fields. The relation owner independently manages /links.
const patch = (id: string, kind: string, value: unknown) => ({
  id,
  kind,
  set: Object.fromEntries(Object.entries(objectValue(value)).map(([key, json]) => [`/${key}`, json])),
});

const sessionEdits = (
  capture: Extract<HistoryCapture, { kind: "session" }>,
  source: HistorySource,
  transcript: Awaited<ReturnType<typeof stageTranscript>>["value"] | null,
  approvals?: ApprovalRequest[],
) => {
  if (!capture.row) throw new Error("History session capture is missing its row");
  const row = approvals ? { ...capture.row, approval_requests: approvals } : capture.row;
  const id = (kind: string) => historyItemId(kind, source.deviceId, source.entityId);
  const value = historySessionSchema.parse({
    ...source,
    row,
    updatedAt: row.updated_at,
    archived: row.archived,
    workspaceId: row.workspace_id,
    transcript,
  });
  const requests = sharedQueue(capture.entries);
  // An empty queue is reusable. Only deleting the session creates a terminal tombstone.
  const queue = patch(id("queue"), "history-queue", historyQueueSchema.parse({ ...source, requests }));
  return [patch(id("session"), "history-session", value), queue] satisfies RecordEdit[];
};
const workspaceEdits = (
  capture: Extract<HistoryCapture, { kind: "workspace" }>,
  source: HistorySource,
  startupLog: Awaited<ReturnType<typeof stageTranscript>>["value"] | null,
) => {
  if (!capture.row) throw new Error("History workspace capture is missing its row");
  const row = capture.row;
  const value = historyWorkspaceSchema.parse({
    ...source,
    row,
    updatedAt: row.updated_at,
    archived: row.archived,
    startupLog,
  });
  return [
    patch(historyItemId("workspace", source.deviceId, source.entityId), "history-workspace", value),
  ] satisfies RecordEdit[];
};

export const prepareHistoryEdits = async (input: {
  capture: HistoryCapture;
  approvals?: ApprovalRequest[];
  source: HistorySource;
  assets: ExtensionAssetsApi;
  signal: AbortSignal;
}) => {
  const { capture, source, assets, signal } = input;
  if (capture.change.deleted) {
    const edits: RecordEdit[] = [
      {
        id: historyItemId(capture.kind, source.deviceId, source.entityId),
        kind: `history-${capture.kind}`,
        delete: true,
      },
    ];
    if (capture.kind === "session")
      edits.push({ id: historyItemId("queue", source.deviceId, source.entityId), kind: "history-queue", delete: true });
    return { edits, cancel: async () => {} };
  }
  const file = capture.file;
  if (file && file.project_id !== source.projectId) throw new Error("History file belongs to another project");
  if (file && !file.hash) throw new Error("History file has no captured hash");
  const staged = file?.hash
    ? await stageTranscript({
        file: {
          path: file.storage_path,
          sha256: file.hash,
          byteLength: file.size_bytes,
          mediaType: file.mime_type ?? undefined,
        },
        operationId: historyIdentity("snapshot", jsonSchema.parse([source, file.hash, file.size_bytes])),
        assets,
        signal,
      })
    : undefined;
  try {
    const edits =
      capture.kind === "session"
        ? sessionEdits(capture, source, staged?.value ?? null, input.approvals)
        : workspaceEdits(capture, source, staged?.value ?? null);
    return {
      edits,
      cancel: async () => {
        await staged?.cancel();
      },
    };
  } catch (error) {
    await staged?.cancel();
    throw error;
  }
};
