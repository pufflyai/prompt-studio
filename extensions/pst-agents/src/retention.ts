import type { ExtensionContextBase, StorageQueryRecord, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import {
  channelApprovalIndex,
  externalWorkspaceIndex,
  learningIndex,
  learningPolicyKey,
  scheduledWakeIndex,
} from "./indexes";
import { type Agent, agentSchema, loadAgent, requireDevice, requireLocalProject } from "./profiles";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { isExpired } from "./run-expiry";
import { isMatchingRunReceipt } from "./run-schema";
import { readRunWorkspaceSessions } from "./run-workspace";
import { readRun, runRef } from "./runs";
import { cancelSavedWakeJobs, wakeOwnerRecord } from "./scheduled-wake-store";
import { agentKey, identityKey, memoryKey, requireSaved, StaleRevision } from "./storage";

// Deleting shared history needs a separate retention policy. Keep cleanup local-only.
async function requireRetentionOwner(ctx: ExtensionContextBase, agent: Agent) {
  await requireLocalProject(ctx);
  await requireDevice(ctx, agent);
}

const historyDays = 90;
const historyCount = 50;
const batchSize = 99;
const revisionInfo = z.object({ agentId: z.string(), createdAt: z.iso.datetime() });
const histories = [
  { index: "identity-revisions", pointer: "identityRevision", prefix: "identity:", key: identityKey },
  { index: "memory-revisions", pointer: "memoryRevision", prefix: "memory:", key: memoryKey },
] as const;

async function guardedDelete(ctx: ExtensionContextBase, profile: StorageRecord, records: StorageRecord[]) {
  // Every admission and head edit changes the profile. Compare it in the same local
  // owner lock as deletion so a newly published current version or receipt wins.
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: profile.recordId,
          expectedRevision: profile.revision,
          set: { "/activeRunId": agentSchema.parse(profile.value).activeRunId },
        },
        ...records.map((record) => ({
          recordId: record.recordId,
          expectedRevision: record.revision,
          deleted: true,
        })),
      ],
    }),
  );
}

type History = (typeof histories)[number];

async function collectCandidate(
  ctx: ExtensionContextBase,
  history: History,
  agent: Agent,
  item: StorageQueryRecord,
  recent: Set<string>,
  now: Date,
) {
  const { recordId, fields } = item;
  if (recordId === ctx.storage.records.id(history.key(agent[history.pointer]))) return;
  const record = await ctx.storage.records.read(recordId);
  if (!record.exists || record.deleted) return;
  const info = revisionInfo.parse(record.value);
  if (info.agentId !== agent.id) throw new Error("History owner changed. Reload before cleanup.");
  if (recent.has(recordId) && Date.parse(info.createdAt) >= now.getTime() - historyDays * 86400_000) return;
  const key = z.string().parse(fields.key);
  if (!key.startsWith(history.prefix)) throw new Error("History identity changed. Reload before cleanup.");
  if (!(await revisionIsUnpinned(ctx, history, agent, item))) return "pinned";
  return record;
}

async function findCandidates(ctx: ExtensionContextBase, history: History, agent: Agent, now: Date) {
  // Unapproved snapshots left by removed memory proposals expire with ordinary history.
  const where = { field: "agentId", op: "eq" as const, value: agent.id };
  const newest = await ctx.storage.records.query({ index: history.index, where, limit: historyCount, fields: [] });
  const recent = new Set(newest.records.map(({ recordId }) => recordId));
  const records: StorageRecord[] = [];
  let cursor: string | undefined;
  let pinned = 0;
  do {
    const page = await ctx.storage.records.query({ index: history.index, where, limit: 100, fields: ["key"], cursor });
    for (const item of page.records) {
      const candidate = await collectCandidate(ctx, history, agent, item, recent, now);
      if (candidate === "pinned") pinned++;
      else if (candidate) records.push(candidate);
      if (records.length === batchSize) break;
    }
    cursor = page.cursor ?? undefined;
  } while (cursor && records.length < batchSize);
  return { records, pinned };
}

/** Retained receipts deliberately have no expiry: expiring a wake key could execute it again. */
export async function cleanupHistory(ctx: ExtensionContextBase, agentId: string, now = new Date()) {
  let removed = 0;
  let pinned = 0;
  for (const history of histories) {
    while (true) {
      const { agent, record: profile } = await loadAgent(ctx.storage, agentId);
      await requireRetentionOwner(ctx, agent);
      const candidates = await findCandidates(ctx, history, agent, now);
      await requireRetentionOwner(ctx, agent);
      if (!candidates.records.length) {
        pinned += candidates.pinned;
        break;
      }
      await guardedDelete(ctx, profile, candidates.records);
      removed += candidates.records.length;
    }
  }
  return { removed, pinned, assetsCollected: false };
}

async function ensureResolvedRuns(ctx: ExtensionContextBase, agent: Agent) {
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: "agent-runs",
      limit: 100,
      fields: ["id"],
      cursor,
      where: { field: "agentId", op: "eq", value: agent.id },
    });
    for (const { fields } of page.records) {
      const run = await readRun(ctx.storage, z.string().parse(fields.id));
      if (run.status === "uncertain" || run.status === "submitting")
        throw new Error("Review and resolve the uncertain run before deleting the agent.");
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
}

async function sweepErasedRecords(
  ctx: ExtensionContextBase,
  profile: StorageRecord,
  index: string,
  canRemove: (record: StorageRecord, item: StorageQueryRecord) => Promise<boolean>,
) {
  const agent = agentSchema.parse(profile.value);
  let removed = 0;
  while (true) {
    const records: StorageRecord[] = [];
    let cursor: string | undefined;
    let retained = 0;
    do {
      const page = await ctx.storage.records.query({
        index,
        limit: 100,
        fields: index === "agent-runs" ? [] : ["key"],
        cursor,
        where: { field: "agentId", op: "eq", value: agent.id },
      });
      for (const item of page.records) {
        const record = await ctx.storage.records.read(item.recordId);
        if (await canRemove(record, item)) records.push(record);
        else retained++;
        if (records.length === batchSize) break;
      }
      cursor = page.cursor ?? undefined;
    } while (cursor && records.length < batchSize);
    if (!records.length) return { removed, retained };
    await requireRetentionOwner(ctx, agent);
    await guardedDelete(ctx, profile, records);
    removed += records.length;
    profile = await ctx.storage.records.read(profile.recordId);
  }
}

async function canRemoveRun(ctx: ExtensionContextBase, record: StorageRecord) {
  const { id } = z.object({ id: z.string() }).parse(record.value);
  const run = await readRun(ctx.storage, id);
  if (run.status === "uncertain" || run.status === "submitting") throw new Error("Resolve the uncertain run first.");
  if (run.status === "abandoned" && run.triggerKind === "scheduled" && run.submissionStarted) {
    if (run.admissionKey) {
      const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey }).catch((error: unknown) => {
        if (isExpired(error)) return null;
        throw error;
      });
      if (isMatchingRunReceipt(run, receipt)) return (await ctx.sessions.get(receipt.sessionId)) === null;
    }
    const linked = await ctx.sessions.query({ anchor: runRef(ctx, run), limit: 1, includeArchived: true });
    if (linked.items.length || linked.nextCursor) return false;
    // The session may still exist in the original workspace without its receipt or link.
    return run.contextWorkspaceId
      ? (await readRunWorkspaceSessions(ctx, run.contextWorkspaceId)).items.length === 0
      : false;
  }
  if (run.status !== "submitted") return true;
  if (!run.sessionId) return false;
  return (await ctx.sessions.get(run.sessionId)) === null;
}

async function revisionIsUnpinned(ctx: ExtensionContextBase, history: History, agent: Agent, item: StorageQueryRecord) {
  const key = z.string().parse(item.fields.key);
  if (!key.startsWith(history.prefix)) throw new Error("History identity changed. Reload before cleanup.");
  for (const index of ["agent-runs", externalWorkspaceIndex.name]) {
    const pins = await ctx.storage.records.query({
      index,
      fields: [],
      limit: 1,
      where: {
        all: [
          { field: "agentId", op: "eq", value: agent.id },
          { field: history.pointer, op: "eq", value: key.slice(history.prefix.length) },
        ],
      },
    });
    if (pins.records.length) return false;
  }
  return true;
}

// The canonical id is reused after deletion. Remove its scheduled work and
// permissions before releasing it, including prompts retained by past occurrences.
async function eraseSettings(ctx: ExtensionContextBase, profile: StorageRecord, agent: Agent) {
  const { records } = ctx.storage;
  let removed = 0;
  async function erase(index: string, value: string) {
    while (true) {
      const page = await records.query({
        index,
        limit: batchSize,
        fields: index === routineIndex.name ? ["id"] : [],
        where: { field: index === occurrenceIndex.name ? "routineId" : "agentId", op: "eq", value },
      });
      if (!page.records.length) return;
      const batch = await Promise.all(page.records.map((row) => records.read(row.recordId)));
      if (index === routineIndex.name) {
        for (const row of page.records) await erase(occurrenceIndex.name, z.string().parse(row.fields.id));
      }
      await requireRetentionOwner(ctx, agent);
      await guardedDelete(ctx, profile, batch);
      removed += batch.length;
      profile = await records.read(profile.recordId);
    }
  }
  for (const index of [routineIndex, channelApprovalIndex, learningIndex]) await erase(index.name, agent.id);
  const policy = await records.read(records.id(learningPolicyKey(agent.id)));
  if (policy.exists && !policy.deleted) {
    await requireRetentionOwner(ctx, agent);
    await guardedDelete(ctx, profile, [policy]);
    removed++;
  }
  return removed;
}

/** Explicit erase can resume from the deleting profile after interruption. */
export async function deleteAgent(ctx: ExtensionContextBase, agentId: string, expectedRevision: string) {
  let profile = await ctx.storage.records.read(ctx.storage.records.id(agentKey(agentId)));
  await requireLocalProject(ctx);
  if (!profile.exists) throw new Error("Supervisor not found.");
  if (profile.deleted) return { deleted: true, removed: 0, retainedRuns: 0, assetsCollected: false };
  const agent = agentSchema.parse(profile.value);
  await requireRetentionOwner(ctx, agent);
  if (agent.configRevision !== expectedRevision) throw new StaleRevision();
  await ensureResolvedRuns(ctx, agent);
  if (!agent.deleting) {
    await requireRetentionOwner(ctx, agent);
    const wakeOwner = await wakeOwnerRecord(ctx.storage, agent);
    await requireRetentionOwner(ctx, agent);
    requireSaved(
      await ctx.storage.records.commitIfCurrent({
        operationId: crypto.randomUUID(),
        edits: [
          { recordId: profile.recordId, expectedRevision: profile.revision, set: { "": { ...agent, deleting: true } } },
          { recordId: wakeOwner.recordId, expectedRevision: wakeOwner.revision, deleted: true },
        ],
      }),
    );
    profile = await ctx.storage.records.read(profile.recordId);
  }
  const settings = await eraseSettings(ctx, profile, agent);
  profile = await ctx.storage.records.read(profile.recordId);
  const runs = await sweepErasedRecords(ctx, profile, "agent-runs", (record) => canRemoveRun(ctx, record));
  profile = await ctx.storage.records.read(profile.recordId);
  // A Slack session has a host receipt even when the worker lost the response.
  // Receipts can expire or become invisible after a sign-in. Check the bound workspace as well.
  const external = await sweepErasedRecords(ctx, profile, externalWorkspaceIndex.name, async (record, item) => {
    const key = z.string().parse(item.fields.key);
    const receipt = await ctx.sessions.submissions.get({ key }).catch((error: unknown) => {
      if (error instanceof Error && error.message === "expired_submission_key") return null;
      throw error;
    });
    if (receipt) return (await ctx.sessions.get(receipt.sessionId)) === null;
    const { workspaceId } = z.object({ workspaceId: z.string().min(1) }).parse(record.value);
    try {
      const sessions = await ctx.sessions.query({ workspaceId, includeArchived: true, limit: 1 });
      return sessions.items.length === 0;
    } catch (error) {
      if ((await ctx.workspaces.get(workspaceId)) === null) return true;
      throw error;
    }
  });
  profile = await ctx.storage.records.read(profile.recordId);
  const posts = await sweepErasedRecords(ctx, profile, "activity-posts", async () => true);
  let removed = posts.removed + runs.removed + settings + external.removed;
  for (const history of histories) {
    profile = await ctx.storage.records.read(profile.recordId);
    const swept = await sweepErasedRecords(ctx, profile, history.index, (_record, item) =>
      revisionIsUnpinned(ctx, history, agent, item),
    );
    removed += swept.removed;
  }
  profile = await ctx.storage.records.read(profile.recordId);
  const wakes = await sweepErasedRecords(ctx, profile, scheduledWakeIndex.name, async (record) => {
    await cancelSavedWakeJobs(ctx, record);
    return true;
  });
  removed += wakes.removed;
  const retainedRuns = runs.retained + external.retained;
  if (retainedRuns) return { deleted: false, removed, retainedRuns, assetsCollected: false };
  profile = await ctx.storage.records.read(profile.recordId);
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: profile.recordId, expectedRevision: profile.revision, deleted: true }],
    }),
  );
  return { deleted: true, removed, retainedRuns: 0, assetsCollected: false };
}
