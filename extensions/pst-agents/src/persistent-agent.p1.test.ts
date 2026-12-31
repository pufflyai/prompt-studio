import { describe, expect, setSystemTime, test } from "bun:test";
import type { ExtensionSession, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import extension from "../extension";
import { activityList } from "./agent-ui";
import { memoryApply } from "./commands";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { applyMemory, readMemory, rollbackMemory } from "./memory";
import { groupMemories } from "./memory-categories";
import { agentRef, configureAgent, createAgent } from "./profiles";
import { readRun, wakeAgent } from "./runs";
import { memoryKey, saveRecords, stageMarkdown } from "./storage";
import { planOpening } from "./supervisor-defaults";
import { views } from "./views";

const codex = { harnessId: "pstdio.harness-codex.harness.codex", model: "test-codex-model" };
const opencode = { harnessId: "pstdio.harness-open-code.harness.opencode" };
const workspace = { id: "workspace-1", projectId: "test-project", rootPath: "/workspace" };
const provenance = [{ kind: "user-authored" as const }];

async function fixture(harness = codex) {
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
        getDevice: async () => ({ deviceId: "device-1", deviceName: "Local" }),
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
    harness,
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

test("Supervisor starts a session with the selected harness in its own folder", async () => {
  const harness = { harnessId: "pstdio.harness-pi.harness.pi", model: "provider/model" };
  const { ctx, agent, submitted, workspaces } = await fixture(harness);
  await wakeAgent(ctx, { agentId: agent.id, key: "first", prompt: "Review this change" });
  expect(submitted).toHaveLength(1);
  expect(submitted[0]).toMatchObject({
    harness,
    workspaceId: workspaces[0]!.id,
    title: expect.stringMatching(/^supervisor: .+/),
  });
});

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

  test("groups follow category order and keep older memories in General without changing session order", async () => {
    const { ctx, agent } = await fixture();
    const saved = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "one", content: "First", category: "workflow", provenance },
      { kind: "add", entryId: "two", content: "Second", provenance },
      { kind: "add", entryId: "three", content: "Third", category: "workflow", provenance },
    ]);
    const groups = groupMemories(saved.categories, saved.entries);
    expect(groups.map((group) => [group.category.name, group.entries.map((entry) => entry.content)])).toEqual([
      ["General", ["Second"]],
      ["Workflow", ["First", "Third"]],
    ]);
    expect(saved.markdown).toBe("First\n\nSecond\n\nThird");
  });

  test("agents can create, reorder and rename categories without rewriting memories", async () => {
    const { ctx, agent } = await fixture();
    const initial = await readMemory(ctx.storage, agent.id);
    expect(initial.categories.map((c) => c.id)).toEqual(["general", "project", "preferences", "workflow", "decisions"]);
    const category = { id: "release", name: "Releases", icon: "rocket", color: "purple" } as const;
    const created = await memoryApply.run(ctx, {
      agentId: agent.id,
      expectedRevision: initial.revision,
      operations: [
        { kind: "set-categories", categories: [...initial.categories, category] },
        { kind: "add", entryId: "ship", category: "release", content: "Ship on Tuesdays", provenance },
      ],
    });
    const renamed = await memoryApply.run(ctx, {
      agentId: agent.id,
      expectedRevision: created.revision,
      operations: [
        {
          kind: "set-categories",
          categories: [{ ...category, name: "Delivery", color: "blue" }, ...initial.categories],
        },
      ],
    });
    expect(renamed.categories[0]).toEqual({ ...category, name: "Delivery", color: "blue" });
    expect(renamed.entries).toEqual(created.entries);
    expect(renamed.markdown).toBe("Ship on Tuesdays");
    expect(await readMemory(ctx.storage, agent.id)).toEqual(renamed);
    await expect(
      applyMemory(ctx.storage, agent.id, created.revision, [
        { kind: "set-categories", categories: initial.categories },
      ]),
    ).rejects.toThrow("revision");
    const restored = await rollbackMemory(ctx.storage, agent.id, renamed.revision, created.revision);
    expect(restored.categories).toEqual(created.categories);
    expect(restored.entries).toEqual(created.entries);
  });

  test("a category update cannot orphan memories or introduce ambiguous names", async () => {
    const { ctx, agent } = await fixture();
    const saved = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "ship", category: "project", content: "Ship on Tuesdays", provenance },
    ]);
    const general = saved.categories[0]!;
    const project = saved.categories[1]!;
    for (const categories of [
      [general],
      [project],
      [general, project, project],
      [general, project, { ...project, id: "other", name: " general " }],
      [general, project, { ...project, id: "other", name: " " }],
    ]) {
      await expect(
        applyMemory(ctx.storage, agent.id, saved.revision, [{ kind: "set-categories", categories }]),
      ).rejects.toThrow();
    }
    await expect(
      applyMemory(ctx.storage, agent.id, saved.revision, [
        { kind: "categorize", entryId: "ship", category: "missing" },
      ]),
    ).rejects.toThrow();
    expect(await readMemory(ctx.storage, agent.id)).toEqual(saved);
    const moved = await applyMemory(ctx.storage, agent.id, saved.revision, [
      { kind: "set-categories", categories: [general] },
      { kind: "categorize", entryId: "ship", category: "general" },
    ]);
    expect(moved.entries[0]).toMatchObject({ category: "general", editedAt: moved.createdAt });
    expect(moved.categories).toEqual([general]);
  });

  test("each memory keeps its own creation and last edit times across saves and rollback", async () => {
    const { ctx, agent } = await fixture();
    const first = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "fact", content: "Original", provenance },
      { kind: "add", entryId: "other", content: "Unchanged", provenance },
    ]);
    expect(first.entries[0]).toMatchObject({ createdAt: first.createdAt });
    expect(first.entries[0]).not.toHaveProperty("editedAt");

    setSystemTime(Date.now() + 60_000);
    try {
      const edited = await applyMemory(ctx.storage, agent.id, first.revision, [
        { kind: "replace", entryId: "fact", content: "Revised", provenance },
      ]);
      const saved = await readMemory(ctx.storage, agent.id);
      expect(saved.entries[0]).toMatchObject({ createdAt: first.createdAt, editedAt: edited.createdAt });
      expect(saved.entries[1]).toEqual(first.entries[1]);
      expect(saved.markdown).toBe("Revised\n\nUnchanged");

      const restored = await rollbackMemory(ctx.storage, agent.id, edited.revision, first.revision);
      expect(restored.entries).toEqual(first.entries);
    } finally {
      setSystemTime();
    }
  });

  test("editing an older memory records only its known edit time", async () => {
    const { ctx, agent } = await fixture();
    const { storage } = ctx;
    await saveRecords(storage, [
      {
        recordId: storage.records.id(memoryKey(agent.memoryRevision)),
        set: { "/entries": [{ entryId: "fact", length: 3, provenance }], "/used": 3 },
        asset: await stageMarkdown(storage, "Old"),
      },
    ]);
    const edited = await applyMemory(storage, agent.id, agent.memoryRevision, [
      { kind: "replace", entryId: "fact", content: "Updated", provenance },
    ]);
    expect(edited.entries[0]).toEqual({ entryId: "fact", content: "Updated", provenance, editedAt: edited.createdAt });
  });

  test("saves long memory without a document character cap", async () => {
    const { ctx, agent } = await fixture();
    const saved = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "first", content: "e\u0301".repeat(10_000), provenance },
      { kind: "add", entryId: "second", content: "x".repeat(10_000), provenance },
    ]);
    expect(saved).toMatchObject({ used: 20_002, markdown: `${"é".repeat(10_000)}\n\n${"x".repeat(10_000)}` });
    expect(saved).not.toHaveProperty("limit");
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
    const editor = extension.views.find(({ id }) => id === "agent-memory")?.body;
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

    expect((await readMemory(ctx.storage, agent.id)).entries).toMatchObject([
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
    endSession();
    const second = await wakeAgent(ctx, { agentId: agent.id, key: "second", prompt: "Review the next change" });

    expect(first).toMatchObject({ status: "submitted", sessionId: "session-1", memoryRevision: firstMemory.revision });
    expect(second).toMatchObject({ status: "submitted", sessionId: "session-2", memoryRevision: newMemory.revision });
    expect((await readRun(ctx.storage, first.id)).memoryRevision).toBe(firstMemory.revision);
    expect(submitted[0]).toMatchObject({
      harness: codex,
      workspaceId: first.contextWorkspaceId,
      prompt: `${planOpening}Review this change`,
    });
    expect(submitted[1]).toMatchObject({
      harness: opencode,
      workspaceId: second.contextWorkspaceId,
      prompt: `${planOpening}Review the next change`,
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
    expect(submitted.map(({ prompt }) => prompt).sort()).toEqual(
      [firstTask, otherTask].sort().map((text) => planOpening + text),
    );
    const firstInput = submitted.find(({ prompt }) => prompt === planOpening + firstTask)!;
    const secondInput = submitted.find(({ prompt }) => prompt === planOpening + otherTask)!;
    expect(firstInput.workspaceId).not.toBe(secondInput.workspaceId);
    expect(workspaces.find(({ id }) => id === firstInput.workspaceId)?.params).toMatchObject({ agentId: agent.id });
    expect(workspaces.find(({ id }) => id === secondInput.workspaceId)?.params).toMatchObject({ agentId: other.id });
  });

  test("pages all Activity without loading an unbounded history", async () => {
    const { ctx, agent, endSession } = await fixture();
    endSession();
    for (let index = 0; index < 51; index++) {
      await wakeAgent(ctx, { agentId: agent.id, key: `activity-${index}`, prompt: "Review" });
    }
    const found = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await activityList.run(ctx, { agentId: agent.id, cursor });
      expect(page.items.length).toBeLessThanOrEqual(25);
      for (const item of page.items) found.add(item.id);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(found.size).toBe(51);
    expect(views.map(({ id }) => String(id))).not.toContain("agent-runs");
    expect(views.find(({ id }) => id === "agent-activity")?.body.kind).toBe("webview");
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

test("Activity uses its exact receipt when the session latest state belongs to another request", async () => {
  const { ctx, agent } = await fixture();
  await wakeAgent(ctx, { agentId: agent.id, key: "original", prompt: "Review" });
  ctx.sessions.get = async () => ({ status: "completed" }) as never;
  const result = await activityList.run(ctx, { agentId: agent.id });
  expect(result.items[0]).toMatchObject({ status: "running", markdown: "Review" });
});
