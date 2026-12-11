import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentIndex, identityIndex, memoryIndex, runIndex } from "./indexes";
import { readMemory } from "./memory";
import { createAgent, loadAgent, readIdentity } from "./profiles";
import { cleanupHistory, deleteAgent } from "./retention";
import { identityKey, memoryKey, runKey, saveRecords, stageMarkdown } from "./storage";

async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, identityIndex, memoryIndex, runIndex]);
  const ctx = makeCommandContext({
    storage,
    params: {},
    projectId: "test-project",
    overrides: {
      extensionId: "pstdio.agents",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        get: async () => ({ id: "workspace", projectId: "test-project", rootPath: "/workspace" }),
        getCapacity: async () => ({ deviceId: "device", deviceName: "Local", activeCount: 0, limit: null }),
      },
    },
  });
  const agent = await createAgent(ctx, {
    name: "Keeper",
    harness: { harnessId: "test" },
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
  await expect(loadAgent(storage, agent.id)).rejects.toThrow("Agent not found");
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

test("deletion checks retained sessions past the newest page before erasing an older resumed run", async () => {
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
  await expect(deleteAgent(ctx, agent.id, agent.configRevision)).rejects.toThrow("active session");
  expect(checked).toContain("old-session");
  expect((await loadAgent(storage, agent.id)).agent.deleting).toBeUndefined();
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
  expect((await readIdentity(storage, agent.id)).markdown).toBe("Current identity");
});

test("a wake admitted during deletion preflight fences erase before any receipt or snapshot is removed", async () => {
  const { ctx, storage, agent } = await fixture();
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  storage.records.commitIfCurrent = async (group) => {
    if (group.edits.some((edit) => edit.set?.["/deleting"] === true)) {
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
