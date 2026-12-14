import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentSchema, profileGeneration } from "./profiles";
import { StaleRevision, saveRecords } from "./storage";

const scheduledWakeSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  profileGeneration: z.string(),
  createdAt: z.string(),
  key: z.string(),
  at: z.string(),
  promptHash: z.string(),
  job: z.object({ id: z.string().optional(), attempt: z.int().positive(), reservedAt: z.string() }).optional(),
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

async function discardWake(storage: ExtensionStorageApi, published: ScheduledWake) {
  for (;;) {
    const { record, wake } = await readScheduledWake(storage, published.id);
    if (!wake || wake.profileGeneration !== published.profileGeneration) return;
    try {
      await saveRecords(storage, [{ recordId: record.recordId, expectedRevision: record.revision, deleted: true }]);
      return;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
}

export async function saveScheduledWake(storage: ExtensionStorageApi, wake: ScheduledWake, ownerId: string) {
  const saved = await readScheduledWake(storage, wake.id);
  if (saved.record.deleted) throw new Error("This key belongs to a deleted wake. Use a new key for a new wake.");
  if (saved.wake) {
    requireMatchingWake(saved.wake, wake);
    return;
  }
  try {
    await saveRecords(storage, [
      { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: wake },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const current = await readScheduledWake(storage, wake.id);
    if (!current.wake) throw error;
    requireMatchingWake(current.wake, wake);
  }
  // Profile deletion also sweeps the wake index. Recheck after publication in case the sweep passed before this save.
  const owner = await storage.records.read(ownerId);
  const agent = agentSchema.safeParse(owner.value);
  if (
    owner.deleted ||
    !agent.success ||
    agent.data.deleting ||
    profileGeneration(agent.data) !== wake.profileGeneration
  ) {
    await discardWake(storage, wake);
    throw new Error("This wake belongs to an earlier Supervisor profile.");
  }
}

export async function reserveWakeAttempt(storage: ExtensionStorageApi, wakeId: string, attempt: number) {
  for (;;) {
    const { record, wake } = await readScheduledWake(storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    if (wake.job?.attempt === attempt) return wake.job;
    if (wake.job && wake.job.attempt > attempt)
      throw new Error("A newer attempt already exists. Use wakes list to check it.");
    const job: NonNullable<ScheduledWake["job"]> = { attempt, reservedAt: new Date().toISOString() };
    try {
      await saveRecords(storage, [
        { recordId: record.recordId, expectedRevision: record.revision, set: { "/job": job } },
      ]);
      return job;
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
    if (!wake?.job || wake.job.attempt !== attempt || wake.job.id) return;
    try {
      await saveRecords(storage, [
        { recordId: record.recordId, expectedRevision: record.revision, set: { "/job/id": jobId } },
      ]);
      return;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
    }
  }
}
