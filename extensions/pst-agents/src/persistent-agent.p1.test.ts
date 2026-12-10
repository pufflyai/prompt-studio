import { describe, expect, test } from "bun:test";
import { DEFAULT_DATA_TABLE_SETTINGS, type ExtensionSession } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { applyMemory, readMemory, rollbackMemory } from "./memory";
import { agentRef, configureAgent, createAgent } from "./profiles";
import { readRun, reconcileRun, wakeAgent } from "./runs";
import { views } from "./views";

const codex = { harnessId: "pstdio.harness-codex.harness.codex", model: "test-codex-model" };
const claude = { harnessId: "pstdio.harness-claude-code.harness.claude-code" };
const workspace = { id: "workspace-1", projectId: "test-project", rootPath: "/workspace" };
const provenance = [{ kind: "user-authored" as const }];

async function fixture() {
  const submitted: Parameters<ReturnType<typeof makeCommandContext>["sessions"]["create"]>[0][] = [];
  let fail = false;
  let status: ExtensionSession["status"] = "in_progress";
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex]);
  const ctx = makeCommandContext({
    projectId: workspace.projectId,
    storage,
    params: {},
    overrides: {
      extensionId: "pstdio.agents",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        get: async (id) => (id === workspace.id ? workspace : null),
        getCapacity: async () => ({ deviceId: "device-1", deviceName: "Local", activeCount: 0, limit: null }),
      },
      sessions: {
        create: async (input) => {
          submitted.push(input);
          if (fail) throw new Error("Session creation response lost");
          return { id: `session-${submitted.length}` } as never;
        },
        get: async (id) => ({ id, status }) as never,
        query: async () => ({ items: [], nextCursor: null }),
      },
    },
  });
  const agent = await createAgent(ctx, {
    name: "Architect",
    identity: "Keep changes small.",
    harness: codex,
    workspaceId: workspace.id,
  });
  return {
    ctx,
    agent,
    submitted,
    loseResponse: () => {
      fail = true;
    },
    endSession: (terminal: ExtensionSession["status"] = "completed") => {
      status = terminal;
    },
  };
}

describe("approved project knowledge", () => {
  test("finds the new agent and its initial memory through the project’s indexed pages", async () => {
    const { ctx, agent } = await fixture();
    const profiles = await ctx.storage.records.query({
      index: "agents",
      where: { field: "deviceId", op: "eq", value: agent.deviceId },
      fields: ["id", "harness", "model"],
    });
    expect(profiles.records.map(({ fields }) => fields)).toEqual([
      { id: agent.id, harness: codex.harnessId, model: codex.model },
    ]);
    const revisions = await ctx.storage.records.query({
      index: "memory-revisions",
      where: { field: "agentId", op: "eq", value: agent.id },
    });
    expect(revisions.records).toHaveLength(1);
  });

  test("accepts an exact Unicode limit and rejects an over-capacity batch without changing the saved revision", async () => {
    const { ctx, agent } = await fixture();
    const saved = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "fact", content: "e\u0301".repeat(2200), provenance },
    ]);
    expect(saved).toMatchObject({ used: 2200, limit: 2200, markdown: "é".repeat(2200) });

    await expect(
      applyMemory(ctx.storage, agent.id, saved.revision, [
        { kind: "replace", entryId: "fact", content: "é".repeat(2199), provenance },
        { kind: "add", entryId: "second", content: "x", provenance },
      ]),
    ).rejects.toThrow("free 2");
    expect(await readMemory(ctx.storage, agent.id)).toEqual(saved);
  });

  test("publishes only one competing batch and rolls back through a distinct revision", async () => {
    const { ctx, agent } = await fixture();
    const changes = ["Keep the contract", "Use the public API"].map((content) =>
      applyMemory(ctx.storage, agent.id, agent.memoryRevision, [{ kind: "add", entryId: "fact", content, provenance }]),
    );
    const settled = await Promise.allSettled(changes);
    expect(settled.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(settled.filter(({ status }) => status === "rejected")).toHaveLength(1);
    const current = await readMemory(ctx.storage, agent.id);
    const rolledBack = await rollbackMemory(ctx.storage, agent.id, current.revision, agent.memoryRevision);
    expect(rolledBack.markdown).toBe("");
    expect(rolledBack.revision).not.toBe(agent.memoryRevision);
    expect((await readMemory(ctx.storage, agent.id, current.revision)).markdown).toBe(current.markdown);
  });
});

describe("manual wakes", () => {
  test("keeps the first session snapshot and starts a fresh session with approved knowledge on a different harness", async () => {
    const { ctx, agent, submitted, endSession } = await fixture();
    const firstMemory = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "fact", content: "First approved fact", provenance },
    ]);
    const first = await wakeAgent(ctx, { agentId: agent.id, key: "first", prompt: "Review this change" });
    const newMemory = await applyMemory(ctx.storage, agent.id, firstMemory.revision, [
      { kind: "replace", entryId: "fact", content: "Revised approved fact", provenance },
    ]);
    await configureAgent(ctx, {
      agentId: agent.id,
      expectedRevision: agent.configRevision,
      name: agent.name,
      workspaceId: workspace.id,
      harness: claude,
    });
    await expect(wakeAgent(ctx, { agentId: agent.id, key: "blocked", prompt: "Do another task" })).rejects.toThrow(
      "active session",
    );
    endSession();
    const second = await wakeAgent(ctx, { agentId: agent.id, key: "second", prompt: "Review the next change" });

    expect(first).toMatchObject({ status: "submitted", sessionId: "session-1", memoryRevision: firstMemory.revision });
    expect(second).toMatchObject({ status: "submitted", sessionId: "session-2", memoryRevision: newMemory.revision });
    expect((await readRun(ctx.storage, first.id)).memoryRevision).toBe(firstMemory.revision);
    expect(submitted[0]).toMatchObject({ harness: codex, workspaceId: workspace.id });
    expect(submitted[0]?.prompt).toContain("First approved fact");
    expect(submitted[0]?.prompt).not.toContain("Revised approved fact");
    expect(submitted[1]).toMatchObject({ harness: claude, workspaceId: workspace.id });
    expect(submitted[1]?.prompt).toContain("Keep changes small.");
    expect(submitted[1]?.prompt).toContain("Revised approved fact");
    expect(submitted[1]?.originalSessionId).toBeUndefined();
  });

  test("keeps a lost submission uncertain and requires resolution before a different wake", async () => {
    const { ctx, agent, submitted, loseResponse } = await fixture();
    loseResponse();
    const request = { agentId: agent.id, key: "same", prompt: "Review this change" };
    const uncertain = await wakeAgent(ctx, request);
    expect(uncertain.status).toBe("uncertain");
    expect(await wakeAgent(ctx, request)).toEqual(uncertain);
    await expect(wakeAgent(ctx, { ...request, prompt: "Different prompt" })).rejects.toThrow("already been used");
    await expect(wakeAgent(ctx, { ...request, key: "new" })).rejects.toThrow("resolve");
    expect(submitted).toHaveLength(1);
    const result = await reconcileRun(ctx, uncertain.id, "abandon");
    expect(result.status).toBe("abandoned");
    expect((await wakeAgent(ctx, request)).status).toBe("abandoned");
    expect(submitted).toHaveLength(1);
  });

  test("links a uniquely anchored failed session whose workspace setup never completed", async () => {
    const { ctx, agent, submitted, loseResponse } = await fixture();
    loseResponse();
    const uncertain = await wakeAgent(ctx, { agentId: agent.id, key: "failed", prompt: "Try a wake" });
    ctx.sessions.query = async ({ anchor } = {}) => {
      expect(anchor?.id).toBe(uncertain.id);
      return {
        items: [{ id: "incomplete-session", workspaceId: null, status: "failed" } as never],
        nextCursor: null,
      };
    };
    const resolution = await reconcileRun(ctx, uncertain.id, "adopt");
    expect(resolution).toMatchObject({ status: "submitted", sessionId: "incomplete-session" });
    expect(submitted).toHaveLength(1);
  });

  test("records the reason for a known pre-admission refusal and allows another wake", async () => {
    const { ctx, agent, submitted } = await fixture();
    const createSession = ctx.sessions.create;
    ctx.sessions.create = async () => {
      const error = new Error("Enable the selected harness in Extensions.");
      error.name = "SessionCreateRefused";
      throw error;
    };
    const request = { agentId: agent.id, key: "refused", prompt: "Try a wake" };
    const refused = await wakeAgent(ctx, request);
    expect(refused).toMatchObject({ status: "refused", reason: "Enable the selected harness in Extensions." });
    expect(await wakeAgent(ctx, request)).toEqual(refused);
    expect(submitted).toHaveLength(0);
    ctx.sessions.create = createSession;
    expect((await wakeAgent(ctx, { ...request, key: "new" })).status).toBe("submitted");
    expect(submitted).toHaveLength(1);
  });

  test("opens a run-history page containing more than 50 linked sessions", async () => {
    const { ctx, agent, endSession } = await fixture();
    endSession();
    for (let index = 0; index < 51; index++) {
      await wakeAgent(ctx, { agentId: agent.id, key: `run-${index}`, prompt: "Review" });
    }
    const lookedUp = new Set<string>();
    ctx.sessions.query = async ({ ids = [] } = {}) => {
      if (ids.length > 50) throw new Error("Too many selected session IDs");
      for (const id of ids) lookedUp.add(id);
      return { items: ids.map((id) => ({ id, status: "completed" }) as never), nextCursor: null };
    };
    const table = views.find(({ id }) => id === "agent-runs")?.body;
    if (table?.kind !== "dataTable") throw new Error("Run history table is missing");
    const result = await table.query(ctx, {
      renderer: { rendererId: "agent-runs", resource: agentRef(ctx, agent) },
      page: { limit: 100, offset: 0, search: "", fields: ["id", "status"] },
      filter: { conjunction: "and", rules: [] },
      sorts: [],
      settings: DEFAULT_DATA_TABLE_SETTINGS,
    });
    expect(result.rows).toHaveLength(51);
    expect(lookedUp.size).toBe(51);
  });

  test("starts a fresh wake when startup recovery has disconnected the prior session", async () => {
    const { ctx, agent, endSession } = await fixture();
    const first = await wakeAgent(ctx, { agentId: agent.id, key: "before-restart", prompt: "Review" });
    expect(first.status).toBe("submitted");
    endSession("disconnected");
    const next = await wakeAgent(ctx, { agentId: agent.id, key: "after-restart", prompt: "Review again" });
    expect(next).toMatchObject({ status: "submitted", sessionId: "session-2" });
  });

  test("shows an in-flight wake as starting in its run history", async () => {
    const { ctx, agent } = await fixture();
    const createSession = ctx.sessions.create;
    const starting = Promise.withResolvers<void>();
    const admit = Promise.withResolvers<void>();
    ctx.sessions.create = async (input) => {
      starting.resolve();
      await admit.promise;
      return createSession(input);
    };
    const pending = wakeAgent(ctx, { agentId: agent.id, key: "slow", prompt: "Review" });
    try {
      await starting.promise;
      const table = views.find(({ id }) => id === "agent-runs")?.body;
      if (table?.kind !== "dataTable") throw new Error("Run history table is missing");
      const result = await table.query(ctx, {
        renderer: { rendererId: "agent-runs", resource: agentRef(ctx, agent) },
        page: { limit: 50, offset: 0, search: "", fields: ["id", "status"] },
        filter: { conjunction: "and", rules: [] },
        sorts: [],
        settings: DEFAULT_DATA_TABLE_SETTINGS,
      });
      const row = result.rows[0]!;
      expect((await readRun(ctx.storage, row.id)).status).toBe("submitting");
      expect(row.values).toMatchObject({ status: "Starting session" });
    } finally {
      admit.resolve();
      await pending;
    }
  });
});
