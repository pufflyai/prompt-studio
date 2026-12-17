import type { ExtensionContextBase, ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { preparePlannerIndexes } from "../data/storage-indexes";
import { plannerSchemaChanged } from "../events";
import type { Deadline, StoredPlan } from "./contracts";
import { milestonesChanged } from "./contracts";

export interface MilestonePlacement {
  ticketId: string;
  deadlineId: string | null;
}
export interface MilestoneMetadata {
  deadlines: Deadline[];
}
const metadataKey = "timeline.deadlines";
export const milestonePlacements = (storage: ExtensionStorageApi) =>
  storage.collection<MilestonePlacement>("timeline.placements");

export const byDate = (left: Deadline, right: Deadline) =>
  left.date.localeCompare(right.date) || (left.name ?? "").localeCompare(right.name ?? "");

// A milestone is named by its id, or on the CLI by its date.
export function findDeadlineId(metadata: MilestoneMetadata, key: string) {
  const matches = metadata.deadlines.filter(({ id, date }) => id === key || date === key);
  if (matches.length !== 1) {
    throw new Error(
      matches.length ? `Several milestones fall on ${key}; use the milestone id.` : `Unknown milestone "${key}".`,
    );
  }

  return matches[0].id;
}

// Assignments also accept "none", which removes the ticket's milestone.
export const deadlineOrNone = (metadata: MilestoneMetadata, key: string) =>
  key === "none" ? null : findDeadlineId(metadata, key);

// Retain only migration completion for this storage API's lifetime; metadata is always read afresh.
const metadataMigrations = new WeakMap<ExtensionStorageApi, Promise<void>>();
const migrateMilestoneMetadata = (storage: ExtensionStorageApi) => {
  const existing = metadataMigrations.get(storage);
  if (existing) return existing;
  const ready = storage
    .scope({ type: "migration", id: "timeline.placements" })
    .migrate(1, async () => {
      const legacy = await storage.get<StoredPlan>("timeline.plan");
      const known = new Set(legacy?.deadlines.map(({ id }) => id) ?? []);
      const seen = new Set<string>();
      const entries = (legacy?.order ?? []).filter(({ ticketId }) => !seen.has(ticketId) && seen.add(ticketId));
      const placements = milestonePlacements(storage);
      for (let start = 0; start < entries.length; start += 8)
        await Promise.all(
          entries.slice(start, start + 8).map(({ ticketId, deadlineId }) =>
            placements.createIfAbsent(ticketId, {
              ticketId,
              deadlineId: deadlineId && known.has(deadlineId) ? deadlineId : null,
            }),
          ),
        );
      await storage.set<MilestoneMetadata>(metadataKey, { deadlines: legacy?.deadlines ?? [] });
      if (legacy) await storage.delete("timeline.plan");
    })
    .then(() => {})
    .catch((error: unknown) => {
      metadataMigrations.delete(storage);
      throw error;
    });
  metadataMigrations.set(storage, ready);
  return ready;
};

/** The old plan record is migration input only. */
export const readMilestones = async (storage: ExtensionStorageApi) => {
  await preparePlannerIndexes(storage);
  await migrateMilestoneMetadata(storage);
  return storedMilestones(storage);
};

export const storedMilestones = async (storage: ExtensionStorageApi) =>
  (await storage.get<MilestoneMetadata>(metadataKey)) ?? { deadlines: [] };

export const saveMilestones = async (
  ctx: Pick<ExtensionContextBase, "storage" | "events">,
  metadata: MilestoneMetadata,
) => {
  await readMilestones(ctx.storage);
  await ctx.storage.set(metadataKey, metadata);
  await ctx.events.emit(milestonesChanged, { reason: "deadline" });
  await ctx.events.emit(plannerSchemaChanged, {});
};

export const clearMilestonePlacements = async (storage: ExtensionStorageApi, deadlineId: string) => {
  for (;;) {
    const page = await storage.records.query({
      index: "timeline-placements",
      where: { field: "deadlineId", op: "eq", value: deadlineId },
      fields: ["ticketId"],
      limit: 100,
    });
    if (!page.records.length) return;
    for (const row of page.records) {
      const ticketId = String(row.fields.ticketId);
      await milestonePlacements(storage).put(ticketId, { ticketId, deadlineId: null });
    }
  }
};

/** Record a ticket's milestone, or null to leave it unscheduled. */
export const placeInMilestone = async (
  storage: ExtensionStorageApi,
  input: { ticketId: string; deadlineId: string | null },
) => {
  const metadata = await readMilestones(storage);
  if (input.deadlineId && !metadata.deadlines.some(({ id }) => id === input.deadlineId))
    throw new Error(`Unknown milestone "${input.deadlineId}".`);
  const next = { ticketId: input.ticketId, deadlineId: input.deadlineId };
  await milestonePlacements(storage).put(input.ticketId, next);
  return next;
};
