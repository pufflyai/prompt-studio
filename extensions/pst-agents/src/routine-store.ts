import type { AssetReference, ExtensionContextBase, ExtensionStorageApi, StorageGroup } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { changed } from "./events";
import { loadAgent, requireDevice } from "./profiles";
import { routinePrompt, routineSchema } from "./routine-config";
import { routineKey } from "./stage-routine";
import { readMarkdown, requireRecord, saveRecords, stageMarkdown } from "./storage";
import { currentProjectStatusPrompt } from "./supervisor-defaults";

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

export async function snapshotProjectCheckPrompt(storage: ExtensionStorageApi, asset: AssetReference) {
  const saved = await readRoutinePrompt(storage, asset);
  const current = currentProjectStatusPrompt(saved);
  return current === saved ? asset : stageMarkdown(storage, JSON.stringify({ prompt: current }));
}

export async function loadRoutine(ctx: ExtensionContextBase, id: string) {
  const record = requireRecord(
    await ctx.storage.records.read(ctx.storage.records.id(routineKey(id))),
    "Routine not found.",
  );
  const routine = routineSchema.parse(record.value);
  const { agent } = await loadAgent(ctx.storage, routine.agentId);
  await requireDevice(ctx, agent);
  return { record, routine, agent };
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
