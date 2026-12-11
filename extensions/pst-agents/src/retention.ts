import type { ExtensionContextBase, StorageQueryRecord, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { type Agent, agentSchema, loadAgent, requireDevice, requireLocalProject } from "./profiles";
import { ensureAvailable } from "./runs";
import { agentKey, identityKey, memoryKey, requireSaved, StaleRevision } from "./storage";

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
  const pin = await ctx.storage.records.query({
    index: "agent-runs",
    limit: 1,
    fields: [],
    where: {
      all: [
        { field: "agentId", op: "eq", value: agent.id },
        { field: history.pointer, op: "eq", value: key.slice(history.prefix.length) },
      ],
    },
  });
  return pin.records.length ? "pinned" : record;
}

async function findCandidates(ctx: ExtensionContextBase, history: History, agent: Agent, now: Date) {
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
      await requireDevice(ctx, agent);
      const candidates = await findCandidates(ctx, history, agent, now);
      await requireDevice(ctx, agent);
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

async function ensureRetainedRunsAvailable(ctx: ExtensionContextBase, agent: Agent) {
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: "agent-runs",
      limit: 100,
      fields: ["id"],
      cursor,
      where: { field: "agentId", op: "eq", value: agent.id },
    });
    for (const { fields } of page.records) await ensureAvailable(ctx, z.string().parse(fields.id));
    cursor = page.cursor ?? undefined;
  } while (cursor);
}

/** Explicit erase can resume from the deleting profile after interruption. */
export async function deleteAgent(ctx: ExtensionContextBase, agentId: string, expectedRevision: string) {
  let profile = await ctx.storage.records.read(ctx.storage.records.id(agentKey(agentId)));
  await requireLocalProject(ctx);
  if (!profile.exists) throw new Error("Agent not found.");
  if (profile.deleted) return { deleted: true, removed: 0, assetsCollected: false, hostSessionsDeleted: false };
  const agent = agentSchema.parse(profile.value);
  await requireDevice(ctx, agent);
  if (agent.configRevision !== expectedRevision) throw new StaleRevision();
  // Older host sessions can resume independently of the latest activeRunId.
  // Read every retained receipt before changing the profile or removing any pins.
  await ensureRetainedRunsAvailable(ctx, agent);
  if (!agent.deleting) {
    await ensureAvailable(ctx, agent.activeRunId);
    await requireDevice(ctx, agent);
    requireSaved(
      await ctx.storage.records.commitIfCurrent({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: profile.recordId, expectedRevision: profile.revision, set: { "/deleting": true } }],
      }),
    );
    profile = await ctx.storage.records.read(profile.recordId);
  }
  let removed = 0;
  for (const index of ["agent-runs", ...histories.map(({ index }) => index)]) {
    while (true) {
      const page = await ctx.storage.records.query({
        index,
        limit: batchSize,
        fields: [],
        where: { field: "agentId", op: "eq", value: agent.id },
      });
      if (!page.records.length) break;
      const records = await Promise.all(page.records.map(({ recordId }) => ctx.storage.records.read(recordId)));
      await requireDevice(ctx, agent);
      await guardedDelete(ctx, profile, records);
      removed += records.length;
      profile = await ctx.storage.records.read(profile.recordId);
    }
  }
  profile = await ctx.storage.records.read(profile.recordId);
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: profile.recordId, expectedRevision: profile.revision, deleted: true }],
    }),
  );
  return { deleted: true, removed, assetsCollected: false, hostSessionsDeleted: false };
}
