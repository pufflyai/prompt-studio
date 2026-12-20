import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionContextBase, ExtensionStorageApi, RecordEdit } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "../data/migrate-storage";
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
const placementKind = "timeline.placements";
const deadlineEdit = (projectId: string, { deadlines }: MilestoneMetadata) => ({
  kind: "setting",
  id: projectRecordId(projectId, metadataKey),
  replace: { deadlines: deadlines.map((deadline) => ({ ...deadline })) },
});
const placementEdit = (projectId: string, item: MilestonePlacement) => ({
  kind: placementKind,
  id: projectCollectionItemId(projectId, placementKind, item.ticketId),
  replace: { value: { ...item } },
});
const save = async ({ records }: ExtensionStorageApi, edits: RecordEdit[], observed?: string) => {
  const result = await records.commit({
    operationId: records.ids.create(),
    edits,
    ...(observed && { observed, conditional: true }),
  });
  if (result.state === "refused") throw new Error("Milestones changed while saving. Retry the operation.");
};
export const milestonePlacements = (storage: ExtensionStorageApi) => {
  const { records } = storage;
  return {
    get: async (ticketId: string) => {
      const row = await records.get(projectCollectionItemId(records.projectId, placementKind, ticketId));
      if (row || !deferredPlans.has(storage)) return row?.value.value as MilestonePlacement | undefined;
      const plan = await readPlan(storage);
      const item = plan?.order.find((entry) => entry.ticketId === ticketId);
      if (!item) return;
      return { ticketId, deadlineId: plan?.deadlines.some((d) => d.id === item.deadlineId) ? item.deadlineId : null };
    },
    put: async (ticketId: string, item: MilestonePlacement) => {
      if (ticketId !== item.ticketId) throw new Error("Milestone ticket identity changed");
      await save(storage, [placementEdit(records.projectId, item)]);
    },
  };
};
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

const deferredPlans = new WeakSet<ExtensionStorageApi>();
const readPlan = async ({ records }: ExtensionStorageApi) =>
  (await records.get(projectRecordId(records.projectId, "timeline.plan")))?.value as unknown as StoredPlan | undefined;

// Keep the plan until the final save. A restart can skip every assignment already made.
const importPlan = async (storage: ExtensionStorageApi) => {
  const { records } = storage;
  const { projectId } = records;
  const id = projectRecordId(projectId, "timeline.plan");
  const plan = await records.get(id);
  if (!plan) return;
  if (!(await records.canMigrate())) {
    deferredPlans.add(storage);
    return;
  }
  const legacy = plan.value as unknown as StoredPlan;
  const known = new Set(legacy.deadlines.map(({ id }) => id));
  const seen = new Set<string>();
  const entries = legacy.order.filter(({ ticketId }) => !seen.has(ticketId) && seen.add(ticketId));
  let at = plan.at;
  for (let start = 0; start < entries.length; start += 100) {
    const edits = entries
      .slice(start, start + 100)
      .map(({ ticketId, deadlineId }) =>
        placementEdit(projectId, { ticketId, deadlineId: deadlineId && known.has(deadlineId) ? deadlineId : null }),
      );
    const existing = await records.getMany(edits.map(({ id }) => id));
    const missing = edits.filter((_, index) => !existing[index]);
    if (missing.length) await save(storage, missing, at);
    const current = await records.get(id);
    if (!current) return;
    if (current.rev !== plan.rev) throw new Error("Milestone plan changed during import");
    at = current.at;
  }
  const metadata = await records.get(projectRecordId(projectId, metadataKey));
  const edits: RecordEdit[] = [{ kind: "setting", id, delete: true }];
  if (!metadata) edits.push(deadlineEdit(projectId, legacy));
  await save(storage, edits, at);
};

// Retain only migration completion for this storage API's lifetime; metadata is always read afresh.
const metadataMigrations = new WeakMap<ExtensionStorageApi, Promise<void>>();
const migrateMilestoneMetadata = (storage: ExtensionStorageApi) => {
  const existing = metadataMigrations.get(storage);
  if (existing) return existing;
  const ready = importPlan(storage).catch((error: unknown) => {
    metadataMigrations.delete(storage);
    throw error;
  });
  metadataMigrations.set(storage, ready);
  return ready;
};

/** The old plan record is migration input only. */
export const readMilestones = async (storage: ExtensionStorageApi) => {
  await migratePlannerStorage({ storage });
  await migrateMilestoneMetadata(storage);
  if (deferredPlans.has(storage)) {
    const plan = await readPlan(storage);
    if (plan && !(await storage.records.get(projectRecordId(storage.records.projectId, metadataKey))))
      return { deadlines: plan.deadlines };
  }
  return storedMilestones(storage);
};

export const storedMilestones = async (storage: ExtensionStorageApi) =>
  ((await storage.records.get(projectRecordId(storage.records.projectId, metadataKey)))?.value as unknown as
    | MilestoneMetadata
    | undefined) ?? { deadlines: [] };

export const saveMilestones = async (
  ctx: Pick<ExtensionContextBase, "storage" | "events">,
  metadata: MilestoneMetadata,
) => {
  await readMilestones(ctx.storage);
  await save(ctx.storage, [deadlineEdit(ctx.storage.records.projectId, metadata)]);
  await ctx.events.emit(milestonesChanged, { reason: "deadline" });
  await ctx.events.emit(plannerSchemaChanged, {});
};

export const clearMilestonePlacements = async (storage: ExtensionStorageApi, deadlineId: string) => {
  for (;;) {
    const page = await storage.records.query({
      kind: placementKind,
      where: { "/value/deadlineId": deadlineId },
      limit: 100,
    });
    if (!page.rows.length) return;
    await save(
      storage,
      page.rows.map(({ kind, id }) => ({ kind, id, set: { "/value/deadlineId": null } })),
      page.at,
    );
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
