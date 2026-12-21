import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import {
  agentIndex,
  channelApprovalIndex,
  externalWorkspaceIndex,
  identityIndex,
  learningIndex,
  learningPolicyKey,
  memoryIndex,
  postIndex,
  runIndex,
  scheduledWakeIndex,
} from "./indexes";
import { readMemory } from "./memory";
import { createAgent, loadAgent, readIdentity } from "./profiles";
import { cleanupHistory, deleteAgent } from "./retention";
import { retentionCommands } from "./retention-commands";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { identityKey, memoryKey, runKey, saveRecords, stageMarkdown } from "./storage";

async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([
    routineIndex,
    occurrenceIndex,
    channelApprovalIndex,
    externalWorkspaceIndex,
    learningIndex,
    postIndex,
    agentIndex,
    identityIndex,
    memoryIndex,
    runIndex,
    scheduledWakeIndex,
  ]);
  const ctx = makeCommandContext({
    storage,
    params: {},
    projectId: "test-project",
    overrides: {
      extensionId: "pstdio.agents",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        getDefault: async () => ({ id: "workspace", projectId: "test-project", rootPath: "/workspace" }),
        getDevice: async () => ({ deviceId: "device", deviceName: "Local" }),
      },
    },
  });
  const agent = await createAgent(ctx, {
    name: "Keeper",
    harness: { harnessId: "pstdio.harness-codex.harness.codex" },
    workspaceId: "workspace",
    identity: "Current identity",
  });
  const asset = await stageMarkdown(storage, "Earlier approved text");
  for (let i = 0; i < 65; i++) {
    const revision = `history-${i.toString().padStart(3, "0")}`;
    await saveRecords(storage, [
      {
        recordId: storage.records.id(identityKey(revision)),
        replace: { agentId: agent.id, createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() },
        asset,
      },
      {
        recordId: storage.records.id(memoryKey(revision)),
        replace: {
          agentId: agent.id,
          revision,
          createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
          used: 21,
          entries: [],
        },
        asset,
      },
    ]);
  }
  return { ctx, storage, agent };
}

const now = new Date("2026-12-11T00:00:00Z");

test("cleanup bounds history while preserving current content and every retained receipt pin", async () => {
  const { ctx, storage, agent } = await fixture();
  await saveRecords(storage, [
    {
      recordId: storage.records.id(runKey("pin")),
      replace: {
        id: "pin",
        agentId: agent.id,
        identityRevision: "history-000",
        memoryRevision: "history-001",
        createdAt: "2026-01-01",
        status: "uncertain",
      },
    },
  ]);
  const first = await cleanupHistory(ctx, agent.id, now);
  expect(first.removed).toBe(30);
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Current identity");
  expect((await readMemory(storage, agent.id)).markdown).toBe("");
  expect(await storage.records.read(storage.records.id(identityKey("history-000")))).toMatchObject({ deleted: false });
  expect(await storage.records.read(storage.records.id(memoryKey("history-001")))).toMatchObject({ deleted: false });
  expect(await storage.records.read(storage.records.id(memoryKey("history-000")))).toMatchObject({ deleted: true });
  expect(await cleanupHistory(ctx, agent.id, now)).toMatchObject({ removed: 0 });
});

test("age expiry keeps old current revisions", async () => {
  const { ctx, storage, agent } = await fixture();
  const result = await cleanupHistory(ctx, agent.id, new Date("2027-12-11"));
  expect(result.removed).toBe(130);
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Current identity");
  expect((await readMemory(storage, agent.id)).markdown).toBe("");
});

test("a concurrent publication fences cleanup before it can delete a newly current snapshot", async () => {
  const { ctx, storage, agent } = await fixture();
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  let changed = false;
  storage.records.commitIfCurrent = async (group) => {
    if (!changed) {
      changed = true;
      const current = await loadAgent(storage, agent.id);
      await saveRecords(storage, [
        {
          recordId: current.record.recordId,
          expectedRevision: current.record.revision,
          set: { "/identityRevision": "history-000" },
        },
      ]);
    }
    return commit(group);
  };
  await expect(cleanupHistory(ctx, agent.id, now)).rejects.toThrow("saved revision changed");
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Earlier approved text");
});

test("owner deletion is repeatable and removes associations without deleting host sessions", async () => {
  const { ctx, storage, agent } = await fixture();
  await deleteAgent(ctx, agent.id, agent.configRevision);
  await expect(loadAgent(storage, agent.id)).rejects.toThrow("Supervisor not found");
  expect(
    (
      await storage.records.query({
        index: "identity-revisions",
        fields: [],
        where: { field: "agentId", op: "eq", value: agent.id },
      })
    ).records,
  ).toHaveLength(0);
  expect(
    (
      await storage.records.query({
        index: "memory-revisions",
        fields: [],
        where: { field: "agentId", op: "eq", value: agent.id },
      })
    ).records,
  ).toHaveLength(0);
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: true });
});

test("deleting a Supervisor erases records left by removed memory proposals", async () => {
  const { ctx, storage, agent } = await fixture();
  const review = storage.records.id("learning:review");
  const policy = storage.records.id(learningPolicyKey(agent.id));
  await saveRecords(storage, [
    { recordId: review, replace: { id: "review", agentId: agent.id, createdAt: "2026-01-01T00:00:00Z" } },
    { recordId: policy, replace: { agentId: agent.id, enabled: true } },
  ]);
  await deleteAgent(ctx, agent.id, agent.configRevision);
  expect((await storage.records.read(review)).deleted).toBe(true);
  expect((await storage.records.read(policy)).deleted).toBe(true);
});

test("converted projects cannot clean or erase agent records", async () => {
  const { ctx, agent } = await fixture();
  ctx.account.projectSyncStatus = async () => ({ state: "synced", offlineReady: true }) as never;
  await expect(cleanupHistory(ctx, agent.id, now)).rejects.toThrow("local single-owner");
  await expect(deleteAgent(ctx, agent.id, agent.configRevision)).rejects.toThrow("local single-owner");
});

test("deletion resumes after interruption and blocks new edits while its sweep is pending", async () => {
  const { ctx, storage, agent } = await fixture();
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  let calls = 0;
  storage.records.commitIfCurrent = async (group) => {
    if (++calls === 2) throw new Error("Interrupted cleanup");
    return commit(group);
  };
  await expect(deleteAgent(ctx, agent.id, agent.configRevision)).rejects.toThrow("Interrupted cleanup");
  await expect(loadAgent(storage, agent.id)).rejects.toThrow("deletion is in progress");
  storage.records.commitIfCurrent = commit;
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: true });
});

test("an unresolved submission prevents owner deletion and leaves its pinned revisions intact", async () => {
  const { ctx, storage, agent } = await fixture();
  const current = await loadAgent(storage, agent.id);
  await saveRecords(storage, [
    {
      recordId: current.record.recordId,
      expectedRevision: current.record.revision,
      set: { "/activeRunId": "uncertain" },
    },
    {
      recordId: storage.records.id(runKey("uncertain")),
      replace: {
        id: "uncertain",
        projectId: ctx.projectId,
        agentId: agent.id,
        createdAt: now.toISOString(),
        promptHash: "hash",
        harness: "test",
        workspaceId: agent.workspaceId,
        configRevision: agent.configRevision,
        identityRevision: agent.identityRevision,
        memoryRevision: agent.memoryRevision,
        status: "uncertain",
        sessionId: null,
        submissionStarted: true,
      },
    },
  ]);
  await expect(deleteAgent(ctx, agent.id, agent.configRevision)).rejects.toThrow("uncertain run");
  expect((await loadAgent(storage, agent.id)).agent.deleting).toBeUndefined();
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Current identity");
});

test("stale staged publication cannot replace current content and cleanup reports its asset limitation", async () => {
  const { updateIdentity } = await import("./profiles");
  const { ctx, storage, agent } = await fixture();
  const staged: Awaited<ReturnType<typeof stageMarkdown>>[] = [];
  const stage = storage.assets.stage.bind(storage.assets);
  storage.assets.stage = async (input) => {
    const asset = await stage(input);
    staged.push(asset);
    return asset;
  };
  const outcomes = await Promise.allSettled([
    updateIdentity(ctx, agent.id, agent.identityRevision, "Approved edit A"),
    updateIdentity(ctx, agent.id, agent.identityRevision, "Approved edit B"),
  ]);
  expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  expect(outcomes.filter(({ status }) => status === "rejected")).toHaveLength(1);
  expect(staged).toHaveLength(2);
  const approved = await readIdentity(storage, agent.id);
  expect((await cleanupHistory(ctx, agent.id, now)).assetsCollected).toBe(false);
  expect(await readIdentity(storage, agent.id)).toEqual(approved);
  for (const asset of staged) await storage.assets.verifyComplete([asset]);
});

test("conversion during staging refuses publication; local status alone never qualifies private storage", async () => {
  const { updateIdentity } = await import("./profiles");
  const { ctx, storage, agent } = await fixture();
  const stage = storage.assets.stage.bind(storage.assets);
  storage.assets.stage = async (input) => {
    const asset = await stage(input);
    ctx.account.projectSyncStatus = async () => ({ state: "synced", offlineReady: true }) as never;
    return asset;
  };
  await expect(updateIdentity(ctx, agent.id, agent.identityRevision, "Changed project identity")).rejects.toThrow(
    "local single-owner",
  );
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Current identity");
});

test("deletion preserves every resumable session past the newest page, including completed runs", async () => {
  const { ctx, storage, agent } = await fixture();
  const checked: string[] = [];
  ctx.sessions.get = async (id) => {
    checked.push(id);
    return { id, status: id === "old-session" ? "in_progress" : "completed" } as never;
  };
  for (let index = 0; index < 105; index++) {
    const id = `retained-${index}`;
    await saveRecords(storage, [
      {
        recordId: storage.records.id(runKey(id)),
        replace: {
          id,
          projectId: ctx.projectId,
          agentId: agent.id,
          createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
          promptHash: "hash",
          harness: "test",
          workspaceId: agent.workspaceId,
          configRevision: agent.configRevision,
          identityRevision: agent.identityRevision,
          memoryRevision: agent.memoryRevision,
          status: "submitted",
          sessionId: index === 0 ? "old-session" : `session-${index}`,
        },
      },
    ]);
  }
  const profile = await loadAgent(storage, agent.id);
  await saveRecords(storage, [
    {
      recordId: profile.record.recordId,
      expectedRevision: profile.record.revision,
      set: { "/activeRunId": "retained-104" },
    },
  ]);
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: false, retainedRuns: 105 });
  expect(checked).toContain("old-session");
  await expect(loadAgent(storage, agent.id)).rejects.toThrow("deletion is in progress");
  expect(
    (
      await storage.records.query({
        index: "agent-runs",
        limit: 200,
        fields: [],
        where: { field: "agentId", op: "eq", value: agent.id },
      })
    ).records,
  ).toHaveLength(105);
  expect((await readIdentity(storage, agent.id, agent.identityRevision)).markdown).toBe("Current identity");
});

test("a wake admitted during deletion preflight fences erase before any receipt or snapshot is removed", async () => {
  const { ctx, storage, agent } = await fixture();
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  let injected = false;
  storage.records.commitIfCurrent = async (group) => {
    if (!injected) {
      injected = true;
      const current = await loadAgent(storage, agent.id);
      await saveRecords(storage, [
        {
          recordId: current.record.recordId,
          expectedRevision: current.record.revision,
          set: { "/activeRunId": "concurrent-wake" },
        },
      ]);
    }
    return commit(group);
  };
  await expect(deleteAgent(ctx, agent.id, agent.configRevision)).rejects.toThrow("saved revision changed");
  expect((await loadAgent(storage, agent.id)).agent.deleting).toBeUndefined();
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Current identity");
  expect((await readMemory(storage, agent.id)).markdown).toBe("");
});

async function retainedRun(
  ctx: Awaited<ReturnType<typeof fixture>>["ctx"],
  agent: Awaited<ReturnType<typeof fixture>>["agent"],
) {
  await saveRecords(ctx.storage, [
    {
      recordId: ctx.storage.records.id(runKey("lifetime")),
      replace: {
        id: "lifetime",
        projectId: ctx.projectId,
        agentId: agent.id,
        createdAt: now.toISOString(),
        promptHash: "hash",
        harness: "test",
        workspaceId: agent.workspaceId,
        configRevision: agent.configRevision,
        identityRevision: agent.identityRevision,
        memoryRevision: agent.memoryRevision,
        status: "submitted",
        sessionId: "lifetime-session",
      },
    },
  ]);
}

test("host follow-up after the final preflight cannot release a session's durable pins", async () => {
  const { ctx, storage, agent } = await fixture();
  await retainedRun(ctx, agent);
  let status = "completed";
  ctx.sessions.get = async (id) => ({ id, status }) as never;
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  storage.records.commitIfCurrent = async (group) => {
    status = "in_progress";
    return commit(group);
  };
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: false, retainedRuns: 1 });
  expect(status).toBe("in_progress");
  expect(await storage.records.read(storage.records.id(runKey("lifetime")))).toMatchObject({ deleted: false });
  expect((await readIdentity(storage, agent.id, agent.identityRevision)).markdown).toBe("Current identity");
  expect((await readMemory(storage, agent.id, agent.memoryRevision)).markdown).toBe("");
});

test("agent deletion cannot delete a host session as the project becomes shared", async () => {
  const { ctx, storage, agent } = await fixture();
  await retainedRun(ctx, agent);
  expect(retentionCommands[2].params).not.toHaveProperty("deleteSessions");
  let converted = false;
  let deletes = 0;
  ctx.account.projectSyncStatus = async () => ({ state: converted ? "synced" : "local", offlineReady: true }) as never;
  ctx.sessions.get = async (id) => {
    converted = true;
    return { id, status: "completed" } as never;
  };
  ctx.sessions.delete = async () => {
    deletes++;
  };
  await expect(deleteAgent(ctx, agent.id, agent.configRevision)).rejects.toThrow("local single-owner");
  expect(converted).toBe(true);
  expect(deletes).toBe(0);
  expect(await storage.records.read(storage.records.id(runKey("lifetime")))).toMatchObject({ deleted: false });
  expect((await readIdentity(storage, agent.id, agent.identityRevision)).markdown).toBe("Current identity");
  expect((await readMemory(storage, agent.id, agent.memoryRevision)).markdown).toBe("");
});

test("an idle completed host session keeps its pins until that exact session is deleted", async () => {
  const { ctx, storage, agent } = await fixture();
  await retainedRun(ctx, agent);
  ctx.sessions.get = async (id) => ({ id, status: "completed" }) as never;
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: false, retainedRuns: 1 });
  const { commands } = await import("./commands");
  const list = commands.find(({ id }) => id === "list");
  if (!list) throw new Error("Agent list command missing");
  expect(await list.run(ctx, {} as never)).toMatchObject({ items: [] });
  ctx.sessions.get = async () => null;
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: true });
  expect(await storage.records.read(storage.records.id(runKey("lifetime")))).toMatchObject({ deleted: true });
});

test("deletion fences an already-read wake even while submitted session pins keep the profile alive", async () => {
  const { wakeAgent } = await import("./runs");
  const { ctx, storage, agent } = await fixture();
  await retainedRun(ctx, agent);
  ctx.sessions.get = async (id) => ({ id, status: "completed" }) as never;
  let created = 0;
  ctx.sessions.create = async () => {
    created++;
    return { id: "unexpected" } as never;
  };
  const commit = storage.records.commit.bind(storage.records);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  storage.records.commit = async (group) => {
    if (group.edits.some(({ set }) => set?.["/activeRunId"] !== undefined)) {
      entered.resolve();
      await resume.promise;
    }
    return commit(group);
  };
  const wake = wakeAgent(ctx, { agentId: agent.id, key: "paused", prompt: "No live harness" });
  await entered.promise;
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: false, retainedRuns: 1 });
  resume.resolve();
  await expect(wake).rejects.toThrow("deletion is in progress");
  expect(created).toBe(0);
});

test("history cleanup uses a bounded physical page and continues its cursor", async () => {
  const { ctx, storage, agent } = await fixture();
  const calls: unknown[] = [];
  storage.assets.collect = async (input) => {
    calls.push(input);
    return { examined: 50, removed: 1, nextCursor: input?.cursor ? null : "next" };
  };
  const partial = await retentionCommands[0].run(ctx, { agentId: agent.id });
  expect(partial).toMatchObject({ assetsCollected: false, assetCollection: { removed: 1, nextCursor: "next" } });
  const result = await retentionCommands[1].run(ctx, { cursor: "next" });
  expect(result).toMatchObject({ assetsCollected: true, assetCollection: { nextCursor: null } });
  expect(calls).toEqual([
    { cursor: undefined, limit: 50 },
    { cursor: "next", limit: 50 },
  ]);
});

test("a host that protects a reachable root reports the block without undoing agent deletion", async () => {
  const { ctx, storage, agent } = await fixture();
  storage.assets.collect = async () => ({
    examined: 0,
    removed: 0,
    nextCursor: null,
    blocked: "unverified_sync_roots",
  });
  const result = await retentionCommands[2].run(ctx, {
    agentId: agent.id,
    expectedRevision: agent.configRevision,
  });
  expect(result).toMatchObject({
    deleted: true,
    assetsCollected: false,
    assetCollection: { blocked: "unverified_sync_roots" },
  });
});

test("an unapproved snapshot left by removed memory proposals expires with ordinary history", async () => {
  const { ctx, storage, agent } = await fixture();
  const recordId = storage.records.id(memoryKey("candidate"));
  await saveRecords(storage, [
    { recordId, replace: { agentId: agent.id, createdAt: "2026-01-01T00:00:00Z", pendingLearning: true } },
  ]);
  await cleanupHistory(ctx, agent.id, now);
  expect((await storage.records.read(recordId)).deleted).toBe(true);
});

test("an external session in a bound workspace retains its snapshots after receipt expiry", async () => {
  const { ctx, storage, agent } = await fixture();
  const recordId = storage.records.id("external-workspace:outside");
  await saveRecords(storage, [
    {
      recordId,
      replace: {
        key: "outside",
        agentId: agent.id,
        workspaceId: "folder",
        identityRevision: agent.identityRevision,
        memoryRevision: agent.memoryRevision,
      },
    },
  ]);
  ctx.sessions.submissions.get = async () => null;
  ctx.sessions.query = async (input) => {
    expect(input).toMatchObject({ workspaceId: "folder", includeArchived: true });
    return { items: [{ id: "archived" }] } as never;
  };
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: false, retainedRuns: 1 });
  expect((await readIdentity(storage, agent.id, agent.identityRevision)).markdown).toBe("Current identity");
  ctx.sessions.query = async () => ({ items: [] }) as never;
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: true });
});

test("a retired channel workspace removed after refusal does not block deletion", async () => {
  const { ctx, storage, agent } = await fixture();
  await saveRecords(storage, [
    {
      recordId: storage.records.id("external-workspace:refused"),
      replace: { key: "refused", agentId: agent.id, workspaceId: "gone", retired: true },
    },
  ]);
  ctx.sessions.submissions.get = async () => null;
  ctx.sessions.query = async () => {
    throw new Error("Workspace not found");
  };
  ctx.workspaces.get = async () => null;
  expect(await deleteAgent(ctx, agent.id, agent.configRevision)).toMatchObject({ deleted: true });
});
