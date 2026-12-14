import type { ExtensionStorageApi, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { StaleRevision, saveRecords } from "./storage";

const scheduledWakeSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  profileGeneration: z.string(),
  createdAt: z.string(),
  key: z.string(),
  at: z.string(),
  promptHash: z.string(),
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

export async function saveScheduledWake(
  storage: ExtensionStorageApi,
  wake: ScheduledWake,
  owner: StorageRecord,
  enabled: boolean,
) {
  const saved = await readScheduledWake(storage, wake.id);
  if (saved.record.deleted) throw new Error("This key belongs to a deleted wake. Use a new key for a new wake.");
  if (!saved.wake) {
    try {
      await saveRecords(storage, [
        { recordId: owner.recordId, expectedRevision: owner.revision, set: { "/enabled": enabled } },
        { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: wake },
      ]);
      return;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      const current = await readScheduledWake(storage, wake.id);
      if (!current.wake) throw error;
      requireMatchingWake(current.wake, wake);
      return;
    }
  }
  requireMatchingWake(saved.wake, wake);
}

export async function rememberWakeAttempt(
  storage: ExtensionStorageApi,
  wakeId: string,
  jobId: string,
  attempt: number,
) {
  for (;;) {
    const { record, wake } = await readScheduledWake(storage, wakeId);
    if (!wake || (wake.job?.attempt ?? 0) > attempt || wake.job?.id === jobId) return;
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
