import type {
  AssetReference,
  ExtensionContextBase,
  ExtensionSession,
  ExtensionStorageApi,
  StorageGroup,
  StorageRecord,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { changed } from "./events";
import { loadAgent, requireDevice } from "./profiles";
import { routinePrompt, routineSchema } from "./routine-config";
import type { AgentRun } from "./run-schema";
import { routineKey } from "./stage-routine";
import { readMarkdown, requireRecord, saveRecords } from "./storage";

export { routineKey };
export const occurrenceKey = (id: string) => `occurrence:${id}`;
export const occurrenceSchema = z.object({
  id: z.string(),
  routineId: z.string(),
  revision: z.string(),
  dueAt: z.string(),
  status: z.enum(["checking", "ready", "submitted", "coalesced", "skipped", "failed", "completed", "cancelled"]),
  reason: z.string().optional(),
  runId: z.string().optional(),
  notificationAttempts: z.number().optional(),
  checkpointCandidate: z.string().optional(),
});
export type Occurrence = z.infer<typeof occurrenceSchema>;

export async function readRoutinePrompt(storage: ExtensionStorageApi, asset: AssetReference | null) {
  // Old assets can also contain executable checks and results. They remain historical data only.
  const payload = JSON.parse(await readMarkdown(storage, asset));
  return routinePrompt.parse(payload.prompt);
}

export async function loadStoredRoutine(ctx: ExtensionContextBase, id: string, current?: StorageRecord) {
  const record = requireRecord(
    current ?? (await ctx.storage.records.read(ctx.storage.records.id(routineKey(id)))),
    "Routine not found.",
  );
  const routine = routineSchema.parse(record.value);
  const { agent } = await loadAgent(ctx.storage, routine.agentId);
  await requireDevice(ctx, agent);
  return { record, routine, agent };
}
export async function loadRoutine(ctx: ExtensionContextBase, id: string) {
  const saved = await loadStoredRoutine(ctx, id);
  if (saved.routine.deleting) throw new Error("Routine not found.");
  return saved;
}
export async function readRoutine(ctx: ExtensionContextBase, id: string) {
  return (await loadRoutine(ctx, id)).routine;
}
export async function loadOccurrence(ctx: ExtensionContextBase, id: string) {
  const record = await ctx.storage.records.read(ctx.storage.records.id(occurrenceKey(id)));
  return record.exists && !record.deleted ? { record, occurrence: occurrenceSchema.parse(record.value) } : null;
}
export async function updateOccurrence(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadOccurrence>>>,
  patch: Partial<Occurrence>,
  edits: StorageGroup["edits"] = [],
) {
  const updated = { ...saved.occurrence, ...patch };
  await saveRecords(ctx.storage, [
    ...edits,
    { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: updated },
  ]);
  const { routine } = await loadRoutine(ctx, saved.occurrence.routineId);
  await changed(ctx, routine.agentId).catch(() => undefined);
  return updated;
}

export function matchesRoutineSession(root: AgentRun, session: ExtensionSession | null) {
  return (
    session?.status === "completed" &&
    !session.archived &&
    session.agent === root.harness &&
    session.workspaceId === root.contextWorkspaceId &&
    (!root.model || session.lastSelectedModel === root.model)
  );
}

export async function routineAdmissionGuard(ctx: ExtensionContextBase, run: AgentRun) {
  if (run.triggerKind !== "routine" && !run.routineId) return {};
  const current = run.routineId ? await loadRoutine(ctx, run.routineId) : null;
  if (
    !current?.routine.enabled ||
    current.routine.revision !== run.routineRevision ||
    (run.threadId &&
      (current.agent.identityRevision !== run.identityRevision ||
        current.agent.configRevision !== run.configRevision ||
        current.agent.memoryRevision !== run.memoryRevision))
  ) {
    const error = new Error("routine_changed: This routine was paused or changed before admission.");
    error.name = "SessionCreateRefused";
    throw error;
  }
  return { preconditions: [{ recordId: current.record.recordId, revision: current.record.revision }] };
}
