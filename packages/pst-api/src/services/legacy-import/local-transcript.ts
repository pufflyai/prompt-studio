import { isDeepStrictEqual } from "node:util";
import { importFileRanges } from "pst-storage";
import type { Json, RecordState, Save } from "pstdio-records";
import { historyOwnerKey } from "../core-records/history/identity";
import { type HistoryTranscript, transcriptChunkBytes } from "../core-records/history/transcript";
import { recordAssetByteOwner } from "../record-storage/asset-identity";
import { requestHash } from "../records/identity";
import type { HistoryPlan, HistoryRow } from "./private-history";
import { receivedTranscript, sessionHead } from "./received-transcript";

export const transcriptFor = async (plan: HistoryPlan, row: HistoryRow, fileId: Json | undefined) => {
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
      mediaType: session ? "application/json" : (file.mime_type ?? "application/octet-stream"),
    },
    transcriptChunkBytes,
  );
};

// A local file may include messages that the publisher has not logged yet.
// Keep the replayed log as the shared base. The original index edit carries the
// local file when present. Otherwise queue a transcript-only save after it.
export const reconcileTranscript = async (
  plan: HistoryPlan,
  row: HistoryRow,
  base: RecordState,
  local: HistoryTranscript | null,
) => {
  if (!local || row.deviceId !== plan.device) return;
  const head = sessionHead(row);
  const published = head ? await receivedTranscript(plan, row, head, local) : null;
  if (isDeepStrictEqual(published, local)) return;
  base.val.transcript = published;
  if (row.pendingId || row.markers.some((m) => m.kind !== "workspace_sessions")) return;
  const { id, kind } = base;
  return {
    id: requestHash(["legacy-transcript", plan.userId, plan.projectId, id, local.sha256]),
    device: plan.device,
    base: 0,
    at: 0,
    changes: [{ id, kind, set: { "/transcript": local } }],
  } satisfies Save;
};
