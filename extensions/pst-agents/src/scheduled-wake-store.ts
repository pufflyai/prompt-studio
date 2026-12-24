import type { ExtensionContextBase, ExtensionStorageApi, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { type Agent, profileGeneration, requireDevice } from "./profiles";
import { requireRecord, requireSaved, runKey, StaleRevision, saveRecords, stageMarkdown } from "./storage";

const scheduledWakeSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  deviceId: z.string(),
  profileGeneration: z.string(),
  createdAt: z.string(),
  key: z.string(),
  at: z.string(),
  promptHash: z.string(),
  cancelled: z.literal(true).optional(),
  cleanupCompleted: z.literal(true).optional(),
  // A deferred attempt starts later than the wake time. Its host job key must keep that input.
  reservation: z.object({ attempt: z.int().positive(), notBefore: z.string().optional() }).optional(),
  job: z.object({ id: z.string(), attempt: z.int().positive() }).optional(),
});

export type ScheduledWake = z.infer<typeof scheduledWakeSchema>;

export async function readScheduledWake(storage: ExtensionStorageApi, id: string) {
  const record = await storage.records.read(storage.records.id(`scheduled-wake:${id}`));
  return { record, wake: record.exists && !record.deleted ? scheduledWakeSchema.parse(record.value) : null };
}

export function requireMatchingWake(
  saved: ScheduledWake | null,
  expected: Pick<ScheduledWake, "profileGeneration" | "at" | "promptHash">,
) {
  if (!saved) throw new Error("Scheduled wake not found.");
  if (saved.profileGeneration !== expected.profileGeneration) {
    throw new Error("This key belongs to an earlier Supervisor profile. Use a new key for a new wake.");
  }
  if (saved.at !== expected.at || saved.promptHash !== expected.promptHash) {
    throw new Error("Use the original time and task when retrying a wake. Use a new key for a different wake.");
  }
}

export async function wakeOwnerRecord(storage: ExtensionStorageApi, agent: Agent) {
  const generation = profileGeneration(agent);
  const recordId = wakeOwnerId(storage, agent.id, generation);
  const existing = await storage.records.read(recordId);
  if (!existing.exists) {
    try {
      await saveRecords(storage, [{ recordId, expectedRevision: existing.revision, replace: { generation } }]);
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
  return storage.records.read(recordId);
}

export const scheduledWakeDispatchId = "wakes.dispatch";
export const scheduledWakeCommandId = `pstdio.agents.command.${scheduledWakeDispatchId}`;

export const wakeAutomationInput = (wakeId: string, at: string, attempt: number) => ({
  command: scheduledWakeCommandId,
  input: { params: { wakeId } },
  notBefore: at,
  key: `${wakeId}:${attempt}`,
});

function refusedBeforeEnqueue(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    ["automation_rate_limited", "automation_scope_denied", "invalid_automation_input"].includes(String(error.code))
  );
}

export async function cancelWakeJobs(ctx: ExtensionContextBase, wake: ScheduledWake) {
  if (wake.cleanupCompleted) return;
  const ids = new Set<string>();
  if (wake.job) ids.add(wake.job.id);
  if (wake.reservation && wake.reservation.attempt !== wake.job?.attempt) {
    // The host looks up the key before applying admission checks to a new job.
    try {
      const { attempt, notBefore } = wake.reservation;
      const job = await ctx.automation.enqueue(wakeAutomationInput(wake.id, notBefore ?? wake.at, attempt));
      ids.add(job.id);
    } catch (error) {
      if (!refusedBeforeEnqueue(error)) throw error;
    }
  }
  for (const id of ids) await cancelWakeJob(ctx, id);
}

export async function cancelWakeJob(ctx: ExtensionContextBase, id: string) {
  const job = await ctx.automation.get(id);
  if (job?.status === "queued" || job?.status === "running") await ctx.automation.cancel(id);
}

export async function rememberWakeCleanup(storage: ExtensionStorageApi, wakeId: string) {
  for (;;) {
    const { record, wake } = await readScheduledWake(storage, wakeId);
    if (!wake?.cancelled || wake.cleanupCompleted) return;
    try {
      await saveRecords(storage, [
        { recordId: record.recordId, expectedRevision: record.revision, set: { "/cleanupCompleted": true } },
      ]);
      return;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
}

export const cancelSavedWakeJobs = (ctx: ExtensionContextBase, record: StorageRecord) =>
  cancelWakeJobs(ctx, scheduledWakeSchema.parse(record.value));

const wakeOwnerId = (storage: ExtensionStorageApi, agentId: string, generation: string) =>
  storage.records.id(`wake-owner:${agentId}:${generation}`);

export const readWakeOwner = (storage: ExtensionStorageApi, wake: ScheduledWake) =>
  storage.records.read(wakeOwnerId(storage, wake.agentId, wake.profileGeneration));

export async function saveScheduledWake(ctx: ExtensionContextBase, wake: ScheduledWake, agent: Agent, prompt: string) {
  const { storage } = ctx;
  const saved = await readScheduledWake(storage, wake.id);
  if (saved.record.deleted) throw new Error("This key belongs to a deleted wake. Use a new key for a new wake.");
  if (saved.wake) {
    requireMatchingWake(saved.wake, wake);
    return;
  }
  try {
    const owner = requireRecord(await wakeOwnerRecord(storage, agent), "Supervisor deletion is in progress.");
    const asset = await stageMarkdown(storage, prompt);
    await requireDevice(ctx, agent);
    // Guard the wake owner's lifetime without changing the profile revision used for session admission.
    await saveRecords(storage, [
      { recordId: owner.recordId, expectedRevision: owner.revision, set: {} },
      { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: wake, asset },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const current = await readScheduledWake(storage, wake.id);
    if (!current.wake) throw error;
    requireMatchingWake(current.wake, wake);
  }
}

export async function reserveWakeAttempt(
  storage: ExtensionStorageApi,
  wakeId: string,
  attempt: number,
  notBefore?: string,
) {
  for (;;) {
    const { record, wake } = await readScheduledWake(storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    if (wake.cancelled) throw new Error("This wake was cancelled. Use a new key to schedule a different wake.");
    const owner = requireRecord(await readWakeOwner(storage, wake), "Supervisor deletion is in progress.");
    if (wake.reservation?.attempt === attempt) return { ...wake.reservation, job: wake.job };
    if (wake.reservation && wake.reservation.attempt > attempt) {
      throw new Error("A newer attempt already exists. Use wakes list to check it.");
    }
    const reservation: { attempt: number; notBefore?: string } = { attempt };
    if (notBefore) reservation.notBefore = notBefore;
    try {
      requireSaved(
        await storage.records.commitIfCurrent({
          operationId: crypto.randomUUID(),
          edits: [
            { recordId: owner.recordId, expectedRevision: owner.revision, set: {} },
            { recordId: record.recordId, expectedRevision: record.revision, set: { "/reservation": reservation } },
          ],
        }),
      );
      return { ...reservation, job: wake.job };
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
}

export async function rememberWakeAttempt(
  storage: ExtensionStorageApi,
  wakeId: string,
  jobId: string,
  attempt: number,
) {
  for (;;) {
    const { record, wake } = await readScheduledWake(storage, wakeId);
    if (!wake || wake.cancelled || (wake.job?.attempt ?? 0) >= attempt) return;
    try {
      await saveRecords(storage, [
        { recordId: record.recordId, expectedRevision: record.revision, set: { "/job": { id: jobId, attempt } } },
      ]);
      return;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
}

export async function cancelScheduledWakeRecord(ctx: ExtensionContextBase, wakeId: string): Promise<ScheduledWake> {
  const { storage } = ctx;
  for (;;) {
    const { wake, record } = await readScheduledWake(storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    await requireDevice(ctx, wake);
    if (wake.cancelled) return wake;
    const run = await storage.records.read(storage.records.id(runKey(wakeId)));
    if (run.exists && !run.deleted) throw new Error("This wake has already started. Open Supervisor Activity.");
    // Fence both the submission and any new enqueue attempt before resolving the last host job.
    try {
      await saveRecords(storage, [
        { recordId: run.recordId, expectedRevision: run.revision, deleted: true },
        { recordId: record.recordId, expectedRevision: record.revision, set: { "": { ...wake, cancelled: true } } },
      ]);
      return { ...wake, cancelled: true };
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
}
