import type { ExtensionContextBase, RecordView } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { learningPolicyKey } from "./indexes";
import { type Agent, agentSchema, loadAgent, profileSlot, requireDevice, requireLocalProject } from "./profiles";
import { isExpired } from "./run-expiry";
import { isMatchingRunReceipt } from "./run-schema";
import { readRunWorkspaceSessions } from "./run-workspace";
import { readRun, runRef } from "./runs";
import { cancelSavedWakeJobs, wakeOwnerRecord } from "./scheduled-wake-store";
import { address, identityKey, memoryKey, requireRecord, StaleRevision, saveRecords } from "./storage";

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

async function guardedDelete(ctx: ExtensionContextBase, profile: RecordView, records: RecordView[]) {
  // Every admission and head edit changes the profile. Compare it in the same local
  // owner lock as deletion so a newly published current version or receipt wins.
  await saveRecords(
    ctx.storage,
    records.map((target) => ({ target, remove: true })),
    [profile],
  );
}

type History = (typeof histories)[number];

async function collectCandidate(
  ctx: ExtensionContextBase,
  history: History,
  agent: Agent,
  item: RecordView,
  recent: Set<string>,
  now: Date,
) {
  const record = item;
  const recordId = record.id;
  if (recordId === address(ctx.storage.records, history.key(agent[history.pointer]))) return;
  const info = revisionInfo.parse(record.value);
  if (info.agentId !== agent.id) throw new Error("History owner changed. Reload before cleanup.");
  if (recent.has(recordId) && Date.parse(info.createdAt) >= now.getTime() - historyDays * 86400_000) return;
  if (!(await revisionIsUnpinned(ctx, history, agent, item))) return "pinned";
  return record;
}

async function findCandidates(ctx: ExtensionContextBase, history: History, agent: Agent, now: Date) {
  // Unapproved snapshots left by removed memory proposals expire with ordinary history.
  const query = { kind: history.index, where: { agentId: agent.id }, orderBy: "createdAt", desc: true };
  const newest = await ctx.storage.records.query({ ...query, limit: historyCount });
  const recent = new Set(newest.rows.map(({ id }) => id));
  const records: RecordView[] = [];
  let cursor: string | undefined;
  let pinned = 0;
  do {
    const page = await ctx.storage.records.query({ ...query, limit: 100, after: cursor });
    for (const item of page.rows) {
      const candidate = await collectCandidate(ctx, history, agent, item, recent, now);
      if (candidate === "pinned") pinned++;
      else if (candidate) records.push(candidate);
      if (records.length === batchSize) break;
    }
    cursor = page.next ?? undefined;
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
      kind: "agent-runs",
      orderBy: "createdAt",
      desc: true,
      limit: 100,
      after: cursor,
      where: { agentId: agent.id },
    });
    for (const { value: fields } of page.rows) {
      const run = await readRun(ctx.storage, z.string().parse(fields.id));
      if (run.status === "uncertain" || run.status === "submitting")
        throw new Error("Review and resolve the uncertain run before deleting the agent.");
    }
    cursor = page.next ?? undefined;
  } while (cursor);
}

async function sweepErasedRecords(
  ctx: ExtensionContextBase,
  profile: RecordView,
  index: string,
  canRemove: (record: RecordView) => Promise<boolean>,
) {
  const agent = agentSchema.parse(profile.value);
  let removed = 0;
  while (true) {
    const records: RecordView[] = [];
    let cursor: string | undefined;
    let retained = 0;
    do {
      const page = await ctx.storage.records.query({
        kind: index,
        limit: 100,
        after: cursor,
        where: { agentId: agent.id },
        ...(["identity-revisions", "memory-revisions", "agent-runs"].includes(index) && {
          orderBy: "createdAt",
          desc: true,
        }),
      });
      for (const record of page.rows) {
        if (await canRemove(record)) records.push(record);
        else retained++;
        if (records.length === batchSize) break;
      }
      cursor = page.next ?? undefined;
    } while (cursor && records.length < batchSize);
    if (!records.length) return { removed, retained };
    await requireRetentionOwner(ctx, agent);
    await guardedDelete(ctx, profile, records);
    removed += records.length;
  }
}

async function canRemoveRun(ctx: ExtensionContextBase, record: RecordView) {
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

async function revisionIsUnpinned(ctx: ExtensionContextBase, history: History, agent: Agent, item: RecordView) {
  const key = z
    .tuple([z.literal("project"), z.literal(ctx.storage.records.projectId), z.literal("kv"), z.string()])
    .parse(JSON.parse(item.id))[3];
  if (!key.startsWith(history.prefix)) throw new Error("History identity changed. Reload before cleanup.");
  for (const kind of ["agent-runs", "external-workspaces"]) {
    const pins = await ctx.storage.records.query({
      kind,
      limit: 1,
      where: { agentId: agent.id, [history.pointer]: key.slice(history.prefix.length) },
    });
    if (pins.rows.length) return false;
  }
  return true;
}

// The canonical id is reused after deletion. Remove its scheduled work and
// permissions before releasing it, including prompts retained by past occurrences.
async function eraseSettings(ctx: ExtensionContextBase, profile: RecordView, agent: Agent) {
  const { records } = ctx.storage;
  let removed = 0;
  async function erase(index: string, value: string) {
    while (true) {
      const page = await records.query({
        kind: index,
        limit: batchSize,
        ...(index === "routine-occurrences"
          ? { orderBy: "dueAt", where: { routineId: value } }
          : { where: { agentId: value }, ...(index === "routines" && { orderBy: "nextDueAt" }) }),
      });
      const batch = page.rows;
      if (!batch.length) return;
      if (index === "routines") {
        for (const row of batch) await erase("routine-occurrences", z.string().parse(row.value.id));
      }
      await requireRetentionOwner(ctx, agent);
      await guardedDelete(ctx, profile, batch);
      removed += batch.length;
    }
  }
  for (const index of ["routines", "channel-approvals", "agent-learning"]) await erase(index, agent.id);
  const policy = await records.get(address(records, learningPolicyKey(agent.id)));
  if (policy) {
    await requireRetentionOwner(ctx, agent);
    await guardedDelete(ctx, profile, [policy]);
    removed++;
  }
  return removed;
}

/** Explicit erase can resume from the deleting profile after interruption. */
export async function deleteAgent(ctx: ExtensionContextBase, agentId: string, expectedRevision: string) {
  let { record: profile } = await profileSlot(ctx.storage, agentId);
  await requireLocalProject(ctx);
  if (!profile) throw new Error("Supervisor not found.");
  if (profile.value.retired) return { deleted: true, removed: 0, retainedRuns: 0, assetsCollected: false };
  const agent = agentSchema.parse(profile.value);
  await requireRetentionOwner(ctx, agent);
  if (agent.configRevision !== expectedRevision) throw new StaleRevision();
  await ensureResolvedRuns(ctx, agent);
  if (!agent.deleting) {
    await requireRetentionOwner(ctx, agent);
    const wakeOwner = await wakeOwnerRecord(ctx.storage, agent);
    await requireRetentionOwner(ctx, agent);
    await saveRecords(ctx.storage, [
      { target: profile, set: { "/deleting": true } },
      { target: requireRecord(wakeOwner, "Wake owner unavailable."), remove: true },
    ]);
  }
  profile = requireRecord(await ctx.storage.records.get(profile.id), "Supervisor not found.");
  const settings = await eraseSettings(ctx, profile, agent);

  const runs = await sweepErasedRecords(ctx, profile, "agent-runs", (record) => canRemoveRun(ctx, record));

  // A Slack session has a host receipt even when the worker lost the response.
  // Receipts can expire or become invisible after a sign-in. Check the bound workspace as well.
  const external = await sweepErasedRecords(ctx, profile, "external-workspaces", async (record) => {
    const key = z.string().parse(record.value.key);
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
  const posts = await sweepErasedRecords(ctx, profile, "activity-posts", async () => true);
  let removed = posts.removed + runs.removed + settings + external.removed;
  for (const history of histories) {
    const swept = await sweepErasedRecords(ctx, profile, history.index, (item) =>
      revisionIsUnpinned(ctx, history, agent, item),
    );
    removed += swept.removed;
  }

  const wakes = await sweepErasedRecords(ctx, profile, "scheduled-wakes", async (record) => {
    await cancelSavedWakeJobs(ctx, record);
    return true;
  });
  removed += wakes.removed;
  const retainedRuns = runs.retained + external.retained;
  if (retainedRuns) return { deleted: false, removed, retainedRuns, assetsCollected: false };

  await saveRecords(ctx.storage, [{ target: profile, replace: { retired: true } }]);
  return { deleted: true, removed, retainedRuns: 0, assetsCollected: false };
}
