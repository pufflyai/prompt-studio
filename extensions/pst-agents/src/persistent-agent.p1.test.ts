import { describe, expect, test } from "bun:test";
import type { ExtensionSession } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { applyMemory, readMemory, rollbackMemory } from "./memory";
import { configureAgent, createAgent } from "./profiles";
import { readRun, reconcileRun, wakeAgent } from "./runs";

const codex = { harnessId: "pstdio.harness-codex.harness.codex" };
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
    endSession: () => {
      status = "completed";
    },
  };
}

describe("approved project knowledge", () => {
  test("finds the new agent and its initial memory through the project’s indexed pages", async () => {
    const { ctx, agent } = await fixture();
    const profiles = await ctx.storage.records.query({
      index: "agents",
      where: { field: "deviceId", op: "eq", value: agent.deviceId },
      fields: ["id", "harness"],
    });
    expect(profiles.records.map(({ fields }) => fields)).toEqual([{ id: agent.id, harness: codex.harnessId }]);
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
});
