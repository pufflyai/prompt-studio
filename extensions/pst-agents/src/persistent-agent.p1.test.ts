import { describe, expect, test } from "bun:test";
import type { SessionSubmissionInput } from "@pstdio/sdk/extensions";
import {
  DEFAULT_DATA_TABLE_SETTINGS,
  type ExtensionSession,
  type SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { memoryApply } from "./commands";
import { editorViews } from "./editors";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { applyMemory, readMemory, rollbackMemory } from "./memory";
import { agentRef, configureAgent, createAgent } from "./profiles";
import { readRun, wakeAgent } from "./runs";
import { views } from "./views";

const codex = { harnessId: "pstdio.harness-codex.harness.codex", model: "test-codex-model" };
const opencode = { harnessId: "pstdio.harness-open-code.harness.opencode" };
const workspace = { id: "workspace-1", projectId: "test-project", rootPath: "/workspace" };
const provenance = [{ kind: "user-authored" as const }];

async function fixture() {
  const submitted: (Extract<SessionSubmissionInput["target"], { kind: "new" }> & { prompt: string })[] = [];
  const workspaces: Array<{ id: string; params: unknown }> = [];
  let fail = false;
  const receipts = new Map<string, SessionSubmissionReceipt>();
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
        getDefault: async () => workspace,
        create: async (input) => {
          const id = `agent-workspace-${workspaces.length + 1}`;
          workspaces.push({ id, params: input.params });
          return { ...workspace, id };
        },
        getCapacity: async () => ({ deviceId: "device-1", deviceName: "Local", activeCount: 0, limit: null }),
      },
      sessions: {
        submissions: {
          get: async ({ key }) => receipts.get(key) ?? null,
          submit: async (input) => {
            let receipt = receipts.get(input.key);
            if (!receipt) {
              if (input.target.kind !== "new") throw new Error("Expected a fresh session");
              submitted.push({ ...input.target, prompt: input.prompt });
              receipt = {
                key: input.key,
                projectId: workspace.projectId,
                deviceId: "device-1",
                sessionId: `session-${submitted.length}`,
                requestId: `request-${submitted.length}`,
                status: status === "in_progress" ? "running" : "completed",
                assistantMessageIds: [],
              };
              receipts.set(input.key, receipt);
            }
            if (fail) {
              fail = false;
              throw new Error("Admission response lost");
            }
            return receipt;
          },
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
    workspaces,
    loseResponse: () => {
      fail = true;
    },
    endSession: (terminal: ExtensionSession["status"] = "completed") => {
      status = terminal;
      for (const receipt of receipts.values()) {
        receipt.status = terminal === "completed" ? "completed" : "failed";
        receipt.exitCause = terminal === "completed" ? "completed" : "worker_lost";
      }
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

  test("reapplies edits to a reviewed revision when another editor deleted touched entries", async () => {
    const { ctx, agent } = await fixture();
    const opened = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "edited", content: "Opening edited entry", provenance },
      { kind: "add", entryId: "removed", content: "Opening removed entry", provenance },
      { kind: "add", entryId: "retained", content: "Opening retained entry", provenance },
    ]);
    const latest = await applyMemory(ctx.storage, agent.id, opened.revision, [
      { kind: "remove", entryId: "edited" },
      { kind: "remove", entryId: "removed" },
      { kind: "replace", entryId: "retained", content: "Current retained entry", provenance },
    ]);
    const editor = editorViews.find(({ id }) => id === "agent-memory")?.body;
    if (editor?.kind !== "controls" || !editor.onApply) throw new Error("Project memory editor is missing");
    const renderer = {
      rendererId: "agent-memory",
      resource: { ...agentRef(ctx, agent), metadata: { revision: opened.revision } },
    };
    ctx.commands.execute = async (command, input) => {
      if (command.id !== memoryApply.id) throw new Error("Unexpected command");
      return { ok: true, status: "success", value: (await memoryApply.run(ctx, input.params as never)) as never };
    };
    const values = {
      reviewedRevision: latest.revision,
      "entry:edited": "Restored draft content",
      "entry:removed": "",
      "entry:retained": "Opening retained entry",
    };
    await expect(editor.onApply(ctx, { renderer, values })).rejects.toThrow("Choose whether to restore");
    expect(await readMemory(ctx.storage, agent.id)).toEqual(latest);

    const query = await editor.query(ctx, { renderer });
    expect(query.params?.find(({ id }) => id === "deleted:edited")).toMatchObject({
      type: "selection",
      options: [expect.objectContaining({ id: "restore" }), expect.objectContaining({ id: "keep-deleted" })],
    });
    await editor.onApply(ctx, { renderer, values: { ...values, "deleted:edited": "restore" } });

    expect((await readMemory(ctx.storage, agent.id)).entries).toEqual([
      { entryId: "retained", content: "Current retained entry", provenance },
      { entryId: "edited", content: "Restored draft content", provenance },
    ]);

    const restored = await readMemory(ctx.storage, agent.id);
    await editor.onApply(ctx, {
      renderer,
      values: {
        reviewedRevision: restored.revision,
        "entry:removed": "A draft the owner chooses to drop",
        "deleted:removed": "keep-deleted",
      },
    });
    expect(await readMemory(ctx.storage, agent.id)).toEqual(restored);
  });
});

describe("manual wakes", () => {
  test("keeps the first session snapshot and starts a fresh session with approved knowledge on a different harness", async () => {
    const { ctx, agent, submitted, workspaces, endSession } = await fixture();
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
      harness: opencode,
    });
    await expect(wakeAgent(ctx, { agentId: agent.id, key: "blocked", prompt: "Do another task" })).rejects.toThrow(
      "active request",
    );
    endSession();
    const second = await wakeAgent(ctx, { agentId: agent.id, key: "second", prompt: "Review the next change" });

    expect(first).toMatchObject({ status: "submitted", sessionId: "session-1", memoryRevision: firstMemory.revision });
    expect(second).toMatchObject({ status: "submitted", sessionId: "session-2", memoryRevision: newMemory.revision });
    expect((await readRun(ctx.storage, first.id)).memoryRevision).toBe(firstMemory.revision);
    expect(submitted[0]).toMatchObject({
      harness: codex,
      workspaceId: first.contextWorkspaceId,
      prompt: "Review this change",
    });
    expect(submitted[1]).toMatchObject({
      harness: opencode,
      workspaceId: second.contextWorkspaceId,
      prompt: "Review the next change",
    });
    expect(workspaces).toMatchObject([
      {
        id: first.contextWorkspaceId,
        params: { agentId: agent.id, identityRevision: agent.identityRevision, memoryRevision: firstMemory.revision },
      },
      {
        id: second.contextWorkspaceId,
        params: { agentId: agent.id, identityRevision: agent.identityRevision, memoryRevision: newMemory.revision },
      },
    ]);
    expect(submitted[1]).not.toHaveProperty("originalSessionId");
  });

  test("legacy concurrent wakes pass verbatim tasks and separate approved snapshots in the same project", async () => {
    const { ctx, agent, submitted, workspaces } = await fixture();
    const other = await seedLegacyAgent(ctx, agent, {
      id: "legacy-guide",
      name: "Guide",
      identity: "Teach in small examples.",
    });
    await Promise.all([
      applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
        { kind: "add", entryId: "fact", content: "Architect memory.", provenance },
      ]),
      applyMemory(ctx.storage, other.id, other.memoryRevision, [
        { kind: "add", entryId: "fact", content: "Guide memory.", provenance },
      ]),
    ]);
    const firstTask = "  Review this e\u0301xample.\r\nKeep the indents.  ";
    const otherTask = "\nTeach concrete examples.\r\n  ";
    const [first, second] = await Promise.all([
      wakeAgent(ctx, { agentId: agent.id, key: "shared", prompt: firstTask }),
      wakeAgent(ctx, { agentId: other.id, key: "shared", prompt: otherTask }),
    ]);
    expect(first.sessionId).not.toBe(second.sessionId);
    expect(submitted.map(({ prompt }) => prompt).sort()).toEqual([firstTask, otherTask].sort());
    const firstInput = submitted.find(({ prompt }) => prompt === firstTask)!;
    const secondInput = submitted.find(({ prompt }) => prompt === otherTask)!;
    expect(firstInput.workspaceId).not.toBe(secondInput.workspaceId);
    expect(workspaces.find(({ id }) => id === firstInput.workspaceId)?.params).toMatchObject({ agentId: agent.id });
    expect(workspaces.find(({ id }) => id === secondInput.workspaceId)?.params).toMatchObject({ agentId: other.id });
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
});

test("run history uses its exact receipt when the session latest state belongs to another request", async () => {
  const { ctx, agent } = await fixture();
  await wakeAgent(ctx, { agentId: agent.id, key: "original", prompt: "Review" });
  ctx.sessions.query = async ({ ids = [] } = {}) => ({
    items: ids.map((id) => ({ id, status: "completed" }) as never),
    nextCursor: null,
  });
  const table = views.find(({ id }) => id === "agent-runs")?.body;
  if (table?.kind !== "dataTable") throw new Error("Missing run history");
  const result = await table.query(ctx, {
    renderer: { rendererId: "agent-runs", resource: agentRef(ctx, agent) },
    page: { limit: 50, offset: 0, search: "", fields: ["id", "status"] },
    filter: { conjunction: "and", rules: [] },
    sorts: [],
    settings: DEFAULT_DATA_TABLE_SETTINGS,
  });
  expect(result.rows[0]?.values).toMatchObject({ status: "Running" });
});
